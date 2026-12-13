/** Fail-closed router for local data operations.
 * When a vault is configured, callers may never silently fall back to legacy
 * plaintext storage. Legacy mode remains available only before vault setup.
 */
export class VaultAccessPolicy {
  constructor({ isVaultConfigured, getVaultStorage, legacy }) {
    if (typeof isVaultConfigured !== 'function' || typeof getVaultStorage !== 'function' || !legacy || typeof legacy !== 'object') {
      throw new TypeError('Configuración de acceso local incompleta.');
    }
    this.isVaultConfigured = isVaultConfigured;
    this.getVaultStorage = getVaultStorage;
    this.legacy = legacy;
  }
  async #run(method, args) {
    if (this.isVaultConfigured()) {
      const storage = this.getVaultStorage();
      if (!storage || typeof storage[method] !== 'function') throw new Error('La bóveda está bloqueada o el servicio cifrado no está disponible. No se usó almacenamiento sin cifrar.');
      return storage[method](...args);
    }
    const fallback = this.legacy[method];
    if (typeof fallback !== 'function') throw new Error(`Operación local no disponible: ${method}.`);
    return fallback(...args);
  }
  saveRecord(record) { return this.#run('saveRecord', [record]); }
  getRecord(id) { return this.#run('getRecord', [id]); }
  allRecords() { return this.#run('allRecords', []); }
  deleteRecord(id, updatedAt) { return this.#run('deleteRecord', [id, updatedAt].filter(v => v !== undefined)); }
  getPreference(key) { return this.#run('getPreference', [key]); }
  getPreferenceMeta(key) { return this.#run('getPreferenceMeta', [key]); }
  setPreference(key, value, updatedAt) { return this.#run('setPreference', [key, value, updatedAt].filter(v => v !== undefined)); }
  allPreferences() { return this.#run('allPreferences', []); }
  allOutbox() { return this.#run('allOutbox', []); }
  removeOutbox(opId) { return this.#run('removeOutbox', [opId]); }
  clearLocalData() { return this.#run('clearLocalData', []); }
}
