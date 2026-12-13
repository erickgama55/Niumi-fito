/**
 * Application-facing fail-closed router for NIÚMI local data.
 * Legacy handlers are available only before a vault credential exists.
 * Once configured, every routed method requires a ready encrypted service.
 */
const METHODS = Object.freeze([
  'saveRecord','getRecord','allRecords','deleteRecord',
  'getPreference','getPreferenceMeta','setPreference',
  'allPreferences','allOutbox','removeOutbox','clearLocalData'
]);

export class VaultAppRouter {
  constructor({ isConfigured, getEncryptedStorage, legacy }) {
    if (typeof isConfigured !== 'function' || typeof getEncryptedStorage !== 'function' || !legacy) {
      throw new TypeError('Configuración incompleta del enrutador de bóveda.');
    }
    this.isConfigured = isConfigured;
    this.getEncryptedStorage = getEncryptedStorage;
    this.legacy = legacy;
    for (const method of METHODS) {
      if (typeof legacy[method] !== 'function') throw new TypeError(`Falta operación heredada: ${method}.`);
    }
  }
  async #call(method, args) {
    if (this.isConfigured()) {
      const storage = this.getEncryptedStorage();
      if (!storage || typeof storage[method] !== 'function') {
        throw new Error('La bóveda está bloqueada o no está verificada. Se rechazó el acceso y no se utilizó almacenamiento en texto claro.');
      }
      return storage[method](...args);
    }
    return this.legacy[method](...args);
  }
  saveRecord(v){ return this.#call('saveRecord',[v]); }
  getRecord(v){ return this.#call('getRecord',[v]); }
  allRecords(){ return this.#call('allRecords',[]); }
  deleteRecord(id,at){ return this.#call('deleteRecord',at===undefined?[id]:[id,at]); }
  getPreference(k){ return this.#call('getPreference',[k]); }
  getPreferenceMeta(k){ return this.#call('getPreferenceMeta',[k]); }
  setPreference(k,v,at){ return this.#call('setPreference',at===undefined?[k,v]:[k,v,at]); }
  allPreferences(){ return this.#call('allPreferences',[]); }
  allOutbox(){ return this.#call('allOutbox',[]); }
  removeOutbox(id){ return this.#call('removeOutbox',[id]); }
  clearLocalData(){ return this.#call('clearLocalData',[]); }
}

export const VAULT_ROUTED_METHODS = METHODS;
