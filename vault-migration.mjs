import { encryptVaultValue, decryptVaultValue } from './vault-crypto.mjs';

/**
 * Safe, restartable local migration engine.
 * Adapter contract: readAll(sourceName), clear(targetName), put(targetName,value),
 * readAll(targetName), writeMeta(key,value). Target stores must be separate from
 * plaintext source stores. This module deliberately never deletes plaintext.
 */
const SOURCES = Object.freeze([
  { source: 'records', target: 'vaultRecords', key: item => item?.id },
  { source: 'prefs', target: 'vaultPreferences', key: item => item?.key },
  { source: 'outbox', target: 'vaultOutbox', key: item => item?.opId }
]);
const validKey = value => typeof value === 'string' && value.length > 0 && value.length <= 512;
const contextFor = (store, key) => `repository/${store}/${encodeURIComponent(key)}`;

export async function migrateLocalDataToVault({ adapter, key, onProgress = () => {}, batchSize = 25 }) {
  if (!adapter || !key || typeof adapter.readAll !== 'function' || typeof adapter.put !== 'function' ||
      typeof adapter.clear !== 'function' || typeof adapter.writeMeta !== 'function') {
    throw new TypeError('Adaptador de migración incompleto.');
  }
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 250) throw new RangeError('Tamaño de lote inválido.');

  const snapshot = {};
  let total = 0;
  for (const entry of SOURCES) {
    const rows = await adapter.readAll(entry.source);
    if (!Array.isArray(rows)) throw new Error(`No se pudo leer ${entry.source}.`);
    snapshot[entry.source] = rows;
    total += rows.length;
  }

  // Clear only the dedicated encrypted staging stores. Plaintext source stores remain untouched.
  for (const entry of SOURCES) await adapter.clear(entry.target);
  await adapter.writeMeta('vaultMigration', {
    status: 'staging', version: 1, startedAt: new Date().toISOString(),
    counts: Object.fromEntries(SOURCES.map(x => [x.source, snapshot[x.source].length]))
  });

  let completed = 0;
  for (const entry of SOURCES) {
    const rows = snapshot[entry.source];
    for (let offset = 0; offset < rows.length; offset += batchSize) {
      const batch = rows.slice(offset, offset + batchSize);
      for (const row of batch) {
        const id = entry.key(row);
        if (!validKey(id)) throw new Error(`Registro sin identificador válido en ${entry.source}.`);
        const envelope = await encryptVaultValue(key, row, contextFor(entry.target, id));
        await adapter.put(entry.target, { id, envelope, encrypted: true, schemaVersion: 1 });
        completed++;
        onProgress({ completed, total, store: entry.source });
      }
    }
  }

  // Full read-back and authenticated decryption before the staging set can be marked ready.
  const verifiedCounts = {};
  for (const entry of SOURCES) {
    const encryptedRows = await adapter.readAll(entry.target);
    const expected = snapshot[entry.source];
    if (encryptedRows.length !== expected.length) throw new Error(`La cantidad de elementos no coincide en ${entry.source}.`);
    const byId = new Map(encryptedRows.map(row => [row.id, row]));
    for (const original of expected) {
      const id = entry.key(original), stored = byId.get(id);
      if (!stored?.encrypted || !stored.envelope) throw new Error(`Falta el registro cifrado ${id}.`);
      const recovered = await decryptVaultValue(key, stored.envelope, contextFor(entry.target, id));
      if (JSON.stringify(recovered) !== JSON.stringify(original)) throw new Error(`La verificación falló para ${id}.`);
    }
    verifiedCounts[entry.source] = encryptedRows.length;
  }

  const result = {
    status: 'verified-not-activated', version: 1,
    completedAt: new Date().toISOString(), total,
    counts: verifiedCounts,
    plaintextRetained: true
  };
  await adapter.writeMeta('vaultMigration', result);
  return result;
}

export const VAULT_MIGRATION_STORES = SOURCES;
