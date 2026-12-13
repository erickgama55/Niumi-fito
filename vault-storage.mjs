/** Domain storage bridge for NIÚMI's encrypted local repository.
 * This module is intentionally separate from the legacy app routes until every
 * caller can be switched together. It never reads or writes plaintext stores.
 */
export class VaultStorageService {
  constructor(repository) {
    if (!repository || !['put','get','getAll','delete','clear'].every(k => typeof repository[k] === 'function')) {
      throw new TypeError('Repositorio cifrado incompleto.');
    }
    this.repository = repository;
  }
  async saveRecord(record) {
    if (!record || typeof record.id !== 'string' || !record.id.trim() || typeof record.kind !== 'string' || !record.data || typeof record.data !== 'object' || Array.isArray(record.data)) throw new Error('Registro inválido.');
    const saved = { ...record, updatedAt: record.updatedAt || new Date().toISOString(), source: record.source || 'local' };
    const op = { opId: `record:${saved.id}`, entity: 'record', action: 'upsert', id: saved.id, payload: saved, updatedAt: saved.updatedAt, createdAt: new Date().toISOString() };
    await this.repository.put('records', saved);
    await this.repository.put('outbox', op);
    return saved;
  }
  getRecord(id) { return this.repository.get('records', id); }
  allRecords() { return this.repository.getAll('records'); }
  async deleteRecord(id, updatedAt = new Date().toISOString()) {
    if (typeof id !== 'string' || !id.trim()) throw new Error('Identificador inválido.');
    await this.repository.delete('records', id);
    await this.repository.put('outbox', { opId: `record:${id}`, entity: 'record', action: 'delete', id, updatedAt, createdAt: updatedAt });
  }
  async getPreference(key) {
    const item = await this.repository.get('preferences', key);
    return item?.value ?? '';
  }
  async getPreferenceMeta(key) {
    const item = await this.repository.get('preferences', key);
    return item?.updatedAt || '';
  }
  async setPreference(key, value, updatedAt = new Date().toISOString()) {
    if (typeof key !== 'string' || !key.trim()) throw new Error('Clave de preferencia inválida.');
    const item = { key, value, updatedAt };
    await this.repository.put('preferences', item);
    if (!key.startsWith('_') && key !== 'pendingDeletes') {
      await this.repository.put('outbox', { opId: `preference:${key}`, entity: 'preference', action: 'upsert', id: key, payload: item, updatedAt, createdAt: updatedAt });
    }
    return item;
  }
  allPreferences() { return this.repository.getAll('preferences'); }
  allOutbox() { return this.repository.getAll('outbox'); }
  removeOutbox(opId) { return this.repository.delete('outbox', opId); }
  async clearLocalData() {
    await this.repository.clear('records');
    await this.repository.clear('preferences');
    await this.repository.clear('outbox');
  }
}
