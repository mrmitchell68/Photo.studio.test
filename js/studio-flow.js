import config from './drive-config.js';
import {createIntake,authorize,chooseFolder,preloadDriveTools,FOLDER_KEY} from './drive-intake.js';
import {newBatch,sendBatch} from './studio-batch.js';
import {loadDraft,saveDraft,clearDraft} from './studio-drafts.js';

export const configured = Boolean(config.clientId && config.projectNumber && config.pickerKey);
export function installStudioFlow({openSheet,toast,button,getPhotos}) {
  if (!configured) return null;
  const key = FOLDER_KEY + ':' + location.pathname.split('/')[1];
  const drive = createIntake();
  let busy = false;
  async function runSaved(status) {
    if (busy || !drive.active()) return;
    busy = true;
    try {
      const run = async () => {
        const b = await loadDraft();
        if (!b) return;
        await sendBatch(drive,b,saveDraft,(n,total)=>{ if(status) status.textContent = 'Saved ' + n + ' of ' + total + ' originals. Keep this app open until queued.'; });
        await clearDraft();
        const msg = 'Queued for background editing. You can close the app.';
        if (status) status.textContent = msg;
        toast(msg,4800);
      };
      if (navigator.locks) await navigator.locks.request('specphoto-studio:'+key,run); else await run();
    } catch (err) {
      if (status) status.textContent = (err?.message || 'Upload interrupted.') + ' Your pending batch is saved. Reopen Studio batch to retry.';
      else toast('Studio upload paused. Open Studio batch to retry.',4000);
    } finally { busy = false; }
  }

  function open(photos = getPhotos(), selectAll = false) {
    openSheet(`<h2>Studio batch</h2>
      <p>Take or choose the photos for one part or mold. Name the folder and tap Done. Your originals will upload without being edited; the agent adds the studio background and stamp later.</p>
      <form id="studioBatchForm">
        <label for="studioFolderName">Folder name</label>
        <input id="studioFolderName" type="text" maxlength="60" required placeholder="e.g. NID Lid Mold">
        <fieldset id="studioSelection"><legend>Unedited photos</legend></fieldset>
        <div class="actions">
          <button type="submit" class="big-btn primary" id="studioDone">Done</button>
          <button type="button" class="big-btn" id="studioConnect">Connect Google Drive</button>
          <button type="button" class="big-btn" id="studioRetry" hidden>Retry pending batch</button>
        </div>
      </form>
      <p id="studioStatus" role="status" aria-live="polite"></p>`, sh => {
      const el = id => sh.querySelector('#'+id);
      const form = el('studioBatchForm'), status = el('studioStatus'), done = el('studioDone');
      const connect = el('studioConnect'), retry = el('studioRetry');
      const list = el('studioSelection'), selected = [];
      for (const [i,p] of photos.entries()) {
        const label = document.createElement('label'); label.className = 'queue-photo';
        const check = document.createElement('input'); check.type = 'checkbox'; check.checked = selectAll || photos.length===1;
        const thumb = document.createElement('img'); thumb.src=p.thumb; thumb.alt='';
        label.append(check,thumb,document.createTextNode('Photo '+(i+1))); list.append(label);
        selected.push({check,p});
      }
      const update = async () => {
        const b = await loadDraft();
        const ready = drive.active() && localStorage.getItem(key);
        done.disabled = Boolean(b) || !ready;
        retry.hidden = !b || !ready;
        connect.hidden = Boolean(ready);
        if (b) status.textContent = 'Pending folder: '+b.name+'. '+(ready?'Retry to finish the upload.':'Reconnect Drive to finish the upload.');
      };
      connect.disabled = true;
      update().catch(() => { status.textContent='This browser could not open your saved photo queue.'; done.disabled=true; });
      if (!drive.active() || !localStorage.getItem(key)) preloadDriveTools().then(()=>{connect.disabled=false;})
        .catch(err=>{ status.textContent=err.message; });
      connect.onclick = async () => {
        connect.disabled = true;
        try {
          const result = await authorize(config);
          drive.signIn(result);
          const saved = localStorage.getItem(key);
          const folder = saved || await chooseFolder(config,result.access_token);
          await drive.verifyFolder(folder);
          localStorage.setItem(key,folder);
          status.textContent = 'Drive connected. Name the folder and tap Done.';
          await update();
          if (await loadDraft()) await runSaved(status);
        } catch (err) {
          drive.reset(); status.textContent=err.message;
          if (localStorage.getItem(key)) status.textContent += ' If this is a different Google account, choose the Drive folder again.';
        } finally { connect.disabled=false; }
      };
      retry.onclick = async () => { retry.disabled=true; await runSaved(status); await update(); retry.disabled=false; };
      form.onsubmit = async e => {
        e.preventDefault();
        if (busy || done.disabled || !drive.active()) {
          status.textContent='Connect Google Drive before sending this batch.'; await update(); return;
        }
        done.disabled = true;
        try {
          if (await loadDraft()) { status.textContent='Finish the previous batch first.'; return; }
          const batch = newBatch({name:el('studioFolderName').value,root:localStorage.getItem(key),photos:selected.filter(x=>x.check.checked).map(x=>x.p)});
          await saveDraft(batch);
          status.textContent='Uploading original photos. Keep this app open until queued.';
          await runSaved(status);
        } catch (err) { status.textContent=err.message; }
        finally { try { await update(); } catch {} }
      };
    });
  }
  button.textContent = 'Studio batch';
  button.onclick = () => open();
  window.addEventListener('online',()=>runSaved());
  return open;
}
