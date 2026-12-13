/** IndexedDB adapters for encrypted vault staging and active repository access. */
const SOURCES = Object.freeze({records:'records',prefs:'prefs',outbox:'outbox'});
const TARGETS = Object.freeze({vaultRecords:'vaultRecords',vaultPreferences:'vaultPreferences',vaultOutbox:'vaultOutbox'});
const requestResult = request => new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||new Error('Error de IndexedDB.'));});
function transactionDone(tx){return new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('Transacción abortada.'));tx.onerror=()=>reject(tx.error||new Error('Error de transacción.'));});}
function assertStore(name, allowed){if(!allowed[name])throw new Error(`Almacén no permitido: ${name}`);return allowed[name];}
export function createIndexedDbVaultMigrationAdapter(db){
  if(!db || typeof db.transaction!=='function') throw new TypeError('Se requiere una conexión IndexedDB abierta.');
  return {
    async readAll(name){const store=assertStore(name,{...SOURCES,...TARGETS});const tx=db.transaction(store,'readonly');const done=transactionDone(tx);const rows=await requestResult(tx.objectStore(store).getAll());await done;return rows||[];},
    async clear(name){const store=assertStore(name,TARGETS);const tx=db.transaction(store,'readwrite');const done=transactionDone(tx);tx.objectStore(store).clear();await done;},
    async put(name,row){const store=assertStore(name,TARGETS);const tx=db.transaction(store,'readwrite');const done=transactionDone(tx);tx.objectStore(store).put(row);await done;},
    async writeMeta(key,value){const tx=db.transaction('vaultMeta','readwrite');const done=transactionDone(tx);tx.objectStore('vaultMeta').put({id:key,value});await done;}
  };
}
/** Active adapter: only opaque encrypted envelopes may be persisted here. */
export function createIndexedDbVaultRepositoryAdapter(db){
  if(!db || typeof db.transaction!=='function') throw new TypeError('Se requiere una conexión IndexedDB abierta.');
  const allowed={vaultRecords:'vaultRecords',vaultPreferences:'vaultPreferences',vaultOutbox:'vaultOutbox'};
  return {
    async get(store,id){const name=assertStore(store,allowed);const tx=db.transaction(name,'readonly');const done=transactionDone(tx);const row=await requestResult(tx.objectStore(name).get(id));await done;return row;},
    async getAll(store){const name=assertStore(store,allowed);const tx=db.transaction(name,'readonly');const done=transactionDone(tx);const rows=await requestResult(tx.objectStore(name).getAll());await done;return rows||[];},
    async put(store,row){const name=assertStore(store,allowed);if(row?.encrypted!==true||!row?.envelope)throw new Error('El adaptador solo acepta sobres cifrados.');const tx=db.transaction(name,'readwrite');const done=transactionDone(tx);tx.objectStore(name).put(row);await done;},
    async delete(store,id){const name=assertStore(store,allowed);const tx=db.transaction(name,'readwrite');const done=transactionDone(tx);tx.objectStore(name).delete(id);await done;},
    async clear(store){const name=assertStore(store,allowed);const tx=db.transaction(name,'readwrite');const done=transactionDone(tx);tx.objectStore(name).clear();await done;}
  };
}
