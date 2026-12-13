import { EncryptedVaultRepository } from './vault-repository.mjs';
import { VaultStorageService } from './vault-storage.mjs';
import { createIndexedDbVaultRepositoryAdapter } from './indexeddb-vault-adapter.mjs';

/**
 * Fail-closed lifecycle for the encrypted local store.
 * Activation is allowed only after a completed, verified staging migration.
 * It never deletes or modifies the legacy plaintext stores.
 */
export class VaultRuntime {
  constructor({ db, migrationStatus }) {
    if (!db || typeof db.transaction !== 'function') throw new TypeError('Se requiere IndexedDB abierta.');
    this.db = db;
    this.migrationStatus = migrationStatus;
    this.repository = null;
    this.service = null;
    this.state = 'locked';
  }
  async unlock(key) {
    if (!key) throw new TypeError('Clave de bóveda inválida.');
    const status = typeof this.migrationStatus === 'function' ? await this.migrationStatus() : this.migrationStatus;
    if (status?.status !== 'verified-not-activated' && status?.status !== 'active') {
      throw new Error('Primero debes preparar y verificar la migración local.');
    }
    const adapter = createIndexedDbVaultRepositoryAdapter(this.db);
    const repository = new EncryptedVaultRepository({ adapter, key });
    const service = new VaultStorageService(repository);
    // Authenticate every staged item before exposing the service to callers.
    const [records, preferences, outbox] = await Promise.all([
      service.allRecords(), service.allPreferences(), service.allOutbox()
    ]);
    const counts = status.counts || {};
    if (status.status === 'verified-not-activated' &&
      (records.length !== counts.records || preferences.length !== counts.prefs || outbox.length !== counts.outbox)) {
      repository.lock();
      throw new Error('La cantidad de datos cifrados no coincide con la migración verificada.');
    }
    if (status.status === 'verified-not-activated') {
      const tx = this.db.transaction('vaultMeta', 'readwrite');
      tx.objectStore('vaultMeta').put({ id: 'vaultMigration', value: { ...status, status: 'active', activatedAt: new Date().toISOString() } });
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error || new Error('No se pudo registrar la activación de la bóveda.')); tx.onabort = () => reject(tx.error || new Error('Activación de bóveda cancelada.')); });
    }
    this.repository = repository;
    this.service = service;
    this.state = 'verified-ready';
    return { state: this.state, counts: { records: records.length, preferences: preferences.length, outbox: outbox.length }, service };
  }
  lock() {
    this.repository?.lock();
    this.repository = null;
    this.service = null;
    this.state = 'locked';
  }
  getStorage() {
    if (this.state !== 'verified-ready' || !this.service) throw new Error('La bóveda está bloqueada o no verificada.');
    return this.service;
  }
}
