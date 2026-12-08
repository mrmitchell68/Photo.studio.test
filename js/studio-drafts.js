// Separate database: do not bump or share the editor's photo/asset schema.
const appPath = location.pathname.split('/')[1] || 'root';
const activeKey = 'pending:' + appPath;
let dbp;
function open() {
  return dbp ||= new Promise((res,rej) => {
    const req = indexedDB.open('spec-photo-direct-queue',1);
    req.onupgradeneeded = () => req.result.createObjectStore('drafts');
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
async function run(mode, action) {
  const db = await open();
  return new Promise((res,rej) => {
    const tx = db.transaction('drafts',mode);
    const req = action(tx.objectStore('drafts'),activeKey);
    tx.oncomplete = () => res(req.result);
    tx.onerror = tx.onabort = () => rej(tx.error || req.error);
  });
}
export const loadDraft = () => run('readonly',(s,k)=>s.get(k));
export const saveDraft = b => run('readwrite',(s,k)=>s.put(b,k));
export const clearDraft = () => run('readwrite',(s,k)=>s.delete(k));
