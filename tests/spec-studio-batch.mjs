import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const moduleFrom = async path => import('data:text/javascript;base64,' + (await readFile(new URL(path,import.meta.url))).toString('base64'));
const {createIntake} = await moduleFrom('../js/drive-intake.js');
const {newBatch,sendBatch,MARKER} = await moduleFrom('../js/studio-batch.js');

const ROOT='DriveRoot001', name='NID Lid Mold';
const records=new Map([[ROOT,{id:ROOT,name:'Originals',mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}}]]);
let serial=0, loseSecondAck=true;
const trace=[];
const originals=[new Uint8Array([255,216,112,15,255,217]),new Uint8Array([137,80,78,71,100])];
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
const api=createIntake({fetcher:async (url,o)=>{
  assert.equal(o.headers.Authorization,'Bearer mock-token');
  assert.equal(o.credentials,'omit');
  const u=new URL(url);
  if(u.pathname.endsWith('/generateIds')) return json({ids:['NewDriveId'+(++serial)]});
  if(o.method==='POST'){
    if(u.pathname==='/drive/v3/files'){
      const item=JSON.parse(o.body);
      if(records.has(item.id)) return json({},409);
      records.set(item.id,item);trace.push('folder:'+item.name);return json(item);
    }
    const ct=o.headers['Content-Type']; assert(ct.startsWith('multipart/related'));
    // Latin-1 conversion preserves byte positions.
    const raw=Buffer.from(await o.body.arrayBuffer());
    const boundary=ct.split('boundary=')[1];
    const parts=raw.toString('latin1').split('--'+boundary);
    const meta=JSON.parse(parts[1].split('\r\n\r\n')[1]);
    if (records.has(meta.id)) return json({},409);
    const headers=parts[2].indexOf('\r\n\r\n');
    const bytes=Buffer.from(parts[2].slice(headers+4,-2),'latin1');
    const item={...meta,size:String(bytes.length)};
    records.set(item.id,item);trace.push(meta.name);
    if(meta.name===MARKER){
      assert.deepEqual(JSON.parse(bytes).photos.map(p=>p.name),['Original 01.jpg','Original 02.png']);
      assert.equal(JSON.parse(bytes).folderId,meta.parents[0]);
    } else {
      assert.deepEqual(bytes,Buffer.from(originals[meta.name.endsWith('jpg')?0:1]));
    }
    if(meta.name==='Original 02.png' && loseSecondAck){loseSecondAck=false;throw Error('Connection lost after Drive stored the file');}
    return json(item);
  }
  return records.has(u.pathname.split('/').at(-1)) ? json(records.get(u.pathname.split('/').at(-1))) : json({},404);
}});
assert.throws(()=>api.signIn({access_token:'mock-token',expires_in:3600,scope:'https://www.googleapis.com/auth/drive'}));
api.signIn({access_token:'mock-token',expires_in:3600,scope:'https://www.googleapis.com/auth/drive.file'});
const batch=newBatch({name,root:ROOT,photos:originals.map((p,i)=>({blob:new Blob([p],{type:i?'image/png':'image/jpeg'})})),jobId:'job1'});
let disk=structuredClone(batch);
const persist=async b=>{disk=structuredClone(b);};
await assert.rejects(sendBatch(api,batch,persist),/Connection lost/);
assert(!trace.includes(MARKER));
assert.equal(await sendBatch(api,structuredClone(disk),persist),'NewDriveId1');
assert.deepEqual(trace,['folder:'+name,'Original 01.jpg','Original 02.png',MARKER]);
assert(!trace.some(v=>v.includes('stamp')));
console.log('PASS: exact folder name, untouched original bytes, ready marker only after all photos, and no duplicate after lost upload acknowledgement.');
