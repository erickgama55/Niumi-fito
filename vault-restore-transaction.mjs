import { EncryptedVaultRepository } from './vault-repository.mjs';
import { validateVaultRestorePayload } from './vault-restore.mjs';
import { decryptVaultValue } from './vault-crypto.mjs';

const ACTIVE = Object.freeze({ records: 'vaultRecords', preferences: 'vaultPreferences', outbox: 'vaultOutbox' });
const STAGING = Object.freeze({ records: 'restoreVaultRecords', preferences: 'restoreVaultPreferences', outbox: 'restoreVaultOutbox' });
const KEY = Object.freeze({ records: 'id', preferences: 'key', outbox: 'opId' });
const context = (kind, id) => `repository/${ACTIVE[kind]}/${encodeURIComponent(id)}`;

function assertAdapter(adapter) {
  for (const method of ['get','getAll','put','delete','clear','replaceFromStaging','clearStaging']) {
    if (typeof adapter?.[method] !== 'function') throw new TypeError(`Falta adapter.${method}().`);
  }
}

/**
 * Restore a previously prevalidated payload without touching active data until
 * every item has been encrypted, staged, read back and successfully decrypted.
 * The final replacement must be one atomic IndexedDB transaction.
 */
export async function restoreVaultFromPlan({ plan, key, adapter }) {
  if (!key) throw new Error('La bóveda debe estar desbloqueada para restaurar.');
  assertAdapter(adapter);
  const checked = validateVaultRestorePayload(plan);
  const logicalStore = physical => Object.keys(ACTIVE).find(kind => ACTIVE[kind] === physical);
  const stagingAdapter = {
    get: (store, id) => { const kind = logicalStore(store); if (!kind) throw new Error('Almacén de bóveda no permitido.'); return adapter.get(STAGING[kind], id); },
    getAll: store => { const kind = logicalStore(store); if (!kind) throw new Error('Almacén de bóveda no permitido.'); return adapter.getAll(STAGING[kind]); },
    put: (store, row) => { const kind = logicalStore(store); if (!kind) throw new Error('Almacén de bóveda no permitido.'); return adapter.put(STAGING[kind], row); },
    delete: (store, id) => { const kind = logicalStore(store); if (!kind) throw new Error('Almacén de bóveda no permitido.'); return adapter.delete(STAGING[kind], id); },
    clear: store => { const kind = logicalStore(store); if (!kind) throw new Error('Almacén de bóveda no permitido.'); return adapter.clear(STAGING[kind]); }
  };
  const repository = new EncryptedVaultRepository({ adapter: stagingAdapter, key });
  const staged = { records: 0, preferences: 0, outbox: 0 };
  let activated = false;
  try {
    // Prove that the supplied session key belongs to the currently open vault
    // before encrypting replacement data with it. Otherwise a caller could
    // accidentally replace a vault using an unrelated but valid AES key.
    for (const kind of ['records', 'preferences', 'outbox']) {
      for (const row of await adapter.getAll(ACTIVE[kind])) {
        if (row?.encrypted !== true || !row.envelope || typeof row.id !== 'string') {
          throw new Error('La bóveda actual contiene datos no cifrados o inválidos; no se puede restaurar.');
        }
        await decryptVaultValue(key, row.envelope, context(kind, row.id));
      }
    }
    await adapter.clearStaging();
    for (const record of checked.records) {
      await repository.put('records', record);
      staged.records++;
    }
    for (const preference of checked.preferences) {
      await repository.put('preferences', preference);
      staged.preferences++;
    }

    // A restore is a clean snapshot: no old pending cloud operations are replayed.
    for (const kind of ['records', 'preferences']) {
      const items = await repository.getAll(kind);
      const expected = kind === 'records' ? checked.records : checked.preferences;
      if (items.length !== expected.length) throw new Error(`La verificación de ${kind} no coincide.`);
      const ids = new Set(items.map(item => item[KEY[kind]]));
      for (const item of expected) if (!ids.has(item[KEY[kind]])) throw new Error(`Falta un elemento de ${kind} durante la verificación.`);
    }

    // Independently validate every staged envelope and its associated data.
    for (const kind of ['records', 'preferences']) {
      for (const row of await adapter.getAll(STAGING[kind])) {
        if (row?.encrypted !== true || !row.envelope || typeof row.id !== 'string') throw new Error('Se encontró un elemento temporal no cifrado.');
        await decryptVaultValue(key, row.envelope, context(kind, row.id));
      }
    }

    await adapter.replaceFromStaging();
    activated = true;
    await adapter.clearStaging();
    return Object.freeze({ activated, counts: Object.freeze({ ...staged }), mode: 'atomic-replacement' });
  } catch (error) {
    if (!activated) {
      try { await adapter.clearStaging(); } catch { /* active data remains untouched */ }
    }
    throw error;
  } finally {
    repository.lock();
  }
}

/** IndexedDB adapter. replaceFromStaging swaps all active stores in one transaction. */
export function createIndexedDbVaultRestoreAdapter(db) {
  if (!db || typeof db.transaction !== 'function') throw new TypeError('Se requiere una conexión IndexedDB abierta.');
  const allowed = new Set([...Object.values(ACTIVE), ...Object.values(STAGING)]);
  const storeName = name => {
    if (!allowed.has(name)) throw new Error(`Almacén de restauración no permitido: ${name}`);
    if (!db.objectStoreNames.contains(name)) throw new Error(`Falta el almacén ${name}; actualiza el esquema IndexedDB antes de restaurar.`);
    return name;
  };
  const done = tx => new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Transacción de restauración abortada.'));
    tx.onerror = () => reject(tx.error || new Error('Error en transacción de restauración.'));
  });
  const request = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error de lectura IndexedDB.'));
  });
  return {
    async get(name, id) {
      const tx = db.transaction(storeName(name), 'readonly'); const complete = done(tx);
      const result = await request(tx.objectStore(name).get(id)); await complete; return result;
    },
    async getAll(name) {
      const tx = db.transaction(storeName(name), 'readonly'); const complete = done(tx);
      const result = await request(tx.objectStore(name).getAll()); await complete; return result || [];
    },
    async put(name, row) {
      if (row?.encrypted !== true || !row?.envelope) throw new Error('El almacén temporal solo acepta sobres cifrados.');
      const tx = db.transaction(storeName(name), 'readwrite'); const complete = done(tx);
      tx.objectStore(name).put(row); await complete;
    },
    async delete(name, id) {
      const tx = db.transaction(storeName(name), 'readwrite'); const complete = done(tx);
      tx.objectStore(name).delete(id); await complete;
    },
    async clear(name) {
      const tx = db.transaction(storeName(name), 'readwrite'); const complete = done(tx);
      tx.objectStore(name).clear(); await complete;
    },
    async clearStaging() {
      const names = Object.values(STAGING).map(storeName);
      const tx = db.transaction(names, 'readwrite'); const complete = done(tx);
      for (const name of names) tx.objectStore(name).clear();
      await complete;
    },
    async replaceFromStaging() {
      const active = Object.values(ACTIVE).map(storeName);
      const staging = Object.values(STAGING).map(storeName);
      const names = [...active, ...staging];
      const tx = db.transaction(names, 'readwrite'); const complete = done(tx);
      const pairs = Object.keys(ACTIVE);
      const rows = Object.create(null);
      let remaining = pairs.length;
      for (const kind of pairs) {
        const req = tx.objectStore(STAGING[kind]).getAll();
        req.onsuccess = () => {
          rows[kind] = req.result || [];
          remaining--;
          if (remaining !== 0) return;
          // All reads and writes happen synchronously inside the final request
          // callback, while the IndexedDB transaction is still active.
          for (const name of active) tx.objectStore(name).clear();
          for (const item of pairs) {
            const target = tx.objectStore(ACTIVE[item]);
            for (const row of rows[item]) target.put(row);
          }
          for (const name of staging) tx.objectStore(name).clear();
        };
        req.onerror = () => { try { tx.abort(); } catch {} };
      }
      await complete;
    }
  };
}
