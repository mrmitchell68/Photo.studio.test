// The named folder holds untouched files. The final marker is written only after
// every original is verified so the worker never opens an incomplete batch.
const types = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' };
export const MARKER = 'SpecPhoto Ready.json';
export function newBatch({name,root,photos,jobId=crypto.randomUUID()}) {
  const title = String(name).normalize('NFC').trim();
  if (!title || title.length > 60 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(title) || !/[\p{L}\p{N}]/u.test(title))
    throw new Error('Enter a folder name up to 60 characters.');
  if (!photos.length || photos.length > 50) throw new Error('Choose 1 to 50 photos for this folder.');
  const items = photos.map((p,i) => {
    if (!Object.hasOwn(types,p.blob?.type) || !p.blob.size || p.blob.size > 25*1024*1024)
      throw new Error('Use JPG, PNG or WebP files up to 25 MB each.');
    return { blob:p.blob, name:'Original ' + String(i+1).padStart(2,'0') + '.' + types[p.blob.type] };
  });
  return { id:jobId, root, name:title, items };
}

export async function sendBatch(api, batch, persist, progress=()=>{}) {
  await api.verifyFolder(batch.root);
  async function reserve(object, field) {
    if (object[field]) return;
    object[field] = await api.reserveId();
    try { await persist(batch); } catch (e) { delete object[field]; throw e; }
  }
  await reserve(batch,'folderId');
  await api.createFolder({name:batch.name,driveId:batch.folderId,folderId:batch.root});
  let count = 0;
  for (const item of batch.items) {
    if (!item.done) {
      await reserve(item,'driveId');
      await api.upload({...item,folderId:batch.folderId});
      item.done = true;
      await persist(batch);
    }
    progress(++count,batch.items.length);
  }
  await reserve(batch,'markerId');
  const marker = {version:2,folderId:batch.folderId,photos:batch.items.map(p=>({id:p.driveId,name:p.name}))};
  await api.upload({name:MARKER,blob:new Blob([JSON.stringify(marker)],{type:'application/json'}),driveId:batch.markerId,folderId:batch.folderId});
  return batch.folderId;
}
