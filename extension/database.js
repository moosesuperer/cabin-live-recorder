const database = new Promise((resolve, reject) => {
  const req = indexedDB.open('live-takes', 1);
  req.onupgradeneeded = () => {
    const db = req.result;
    db.createObjectStore('sessions', {keyPath:'id'});
    for (const name of ['parts','chat','metrics']) db.createObjectStore(name, {keyPath:['id','seq']});
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function transaction(stores, mode, perform) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = perform(tx);
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error || new Error('本地暂存失败'));
    tx.onerror = () => reject(tx.error);
  });
}
export function put(store, row) {
  return transaction(store, 'readwrite', tx => tx.objectStore(store).put(row));
}
export function append(store, rows) {
  return transaction(store, 'readwrite', tx => {for (const row of rows) tx.objectStore(store).add(row)});
}
const range = id => IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);
export function list(store, id) {
  return transaction(store, 'readonly', tx => tx.objectStore(store).getAll(id ? range(id) : undefined));
}
export function countRows(store,id) {
  return transaction(store,'readonly',tx=>tx.objectStore(store).count(range(id)));
}
export async function lastPart(id) {
  const cursor=await transaction('parts','readonly',tx=>tx.objectStore('parts').openCursor(range(id),'prev'));
  return cursor?.value;
}
export function erase(id) {
  return transaction(['sessions','parts','chat','metrics'],'readwrite', tx => {
    tx.objectStore('sessions').delete(id);
    for (const name of ['parts','chat','metrics']) tx.objectStore(name).delete(range(id));
  });
}
