// Browser-side Drive intake. Only the user's selected folder is authorized.
const BASE = 'https://www.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const FOLDER_KEY = 'photoapp.studio.folder.v1';
const ID = /^[A-Za-z0-9_-]{8,200}$/;
const fields = 'id,name,size,parents,mimeType,capabilities(canAddChildren),trashed';
const safeId = x => { if (typeof x !== 'string' || !ID.test(x)) throw new Error('Invalid Drive destination.'); return x; };

export function createIntake({ fetcher = fetch } = {}) {
  let token = '', expiresAt = 0;
  const active = () => Boolean(token && Date.now() + 30000 < expiresAt);
  const reset = () => { token = ''; expiresAt = 0; };
  const signIn = res => {
    if (!res?.access_token || !Number.isFinite(+res.expires_in) || +res.expires_in < 60 ||
        !String(res.scope || '').split(/\s+/).includes(SCOPE)) throw new Error('Allow access to selected Drive files to continue.');
    token = res.access_token; expiresAt = Date.now() + Number(res.expires_in) * 1000;
  };
  async function request(path, opts) {
    if (!active()) throw new Error('Connect Google Drive to continue.');
    const headers = { ...opts?.headers, Authorization: 'Bearer ' + token };
    const r = await fetcher(BASE + path, { ...opts, headers, credentials:'omit', redirect:'error', cache:'no-store' });
    if (r.status === 401) reset();
    return r;
  }
  async function get(id) {
    const r = await request('/drive/v3/files/' + safeId(id) + '?fields=' + encodeURIComponent(fields));
    if (!r.ok) throw new Error(r.status === 401 ? 'Reconnect Drive to continue.' : 'Drive could not confirm the selected file or folder.');
    return r.json();
  }
  async function verifyFolder(id) {
    const f = await get(id);
    if (f.id !== id || f.name !== 'Originals' || f.trashed || f.mimeType !== 'application/vnd.google-apps.folder' || !f.capabilities?.canAddChildren)
      throw new Error('Choose the writable Originals folder in DCT → Spec Photos.');
    return f;
  }
  async function reserveId() {
    const r = await request('/drive/v3/files/generateIds?count=1&space=drive&type=files');
    if (!r.ok) throw new Error('Drive could not reserve an upload.');
    return safeId((await r.json()).ids?.[0]);
  }
  async function createFolder({name,driveId,folderId}) {
    safeId(driveId); safeId(folderId);
    const r = await request('/drive/v3/files?fields=' + encodeURIComponent(fields), {
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        id:driveId,name,parents:[folderId],mimeType:'application/vnd.google-apps.folder'
      })
    });
    const f = r.ok ? await r.json() : r.status === 409 ? await get(driveId) : null;
    if (!f || f.id !== driveId || f.name !== name || !f.parents?.includes(folderId) || f.mimeType !== 'application/vnd.google-apps.folder' || f.trashed)
      throw new Error('Drive did not verify the new batch folder.');
    return f;
  }
  async function upload({blob,name,driveId,folderId}) {
    safeId(driveId); safeId(folderId);
    const marker = name === 'SpecPhoto Ready.json' && blob.type === 'application/json' && blob.size < 65536;
    if ((!marker && !/^image\/(jpeg|png|webp)$/.test(blob.type)) || !blob.size || blob.size > 25 * 1024 * 1024) throw new Error('Use a JPG, PNG or WebP photo up to 25 MB.');
    const boundary = 'studio-' + crypto.randomUUID();
    const meta = JSON.stringify({ id: driveId, name, parents: [folderId], mimeType: blob.type });
    const body = new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+meta+'\r\n--'+boundary+'\r\nContent-Type: '+blob.type+'\r\n\r\n',blob,'\r\n--'+boundary+'--\r\n']);
    let r;
    if (blob.size <= 5 * 1024 * 1024) {
      r = await request('/upload/drive/v3/files?uploadType=multipart&fields=' + encodeURIComponent(fields), {
        method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body
      });
    } else {
      const session = await request('/upload/drive/v3/files?uploadType=resumable&fields=' + encodeURIComponent(fields), {
        method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':blob.type,'X-Upload-Content-Length':String(blob.size)},body:meta
      });
      if (session.ok) {
        const url = new URL(session.headers.get('Location') || '', BASE);
        if (url.origin !== BASE || !url.pathname.startsWith('/upload/drive/')) throw new Error('Drive returned an unexpected upload address.');
        r = await request(url.pathname+url.search,{method:'PUT',headers:{'Content-Type':blob.type},body:blob});
      } else r = session;
    }
    const f = r.ok ? await r.json() : r.status === 409 ? await get(driveId) : null;
    if (!f) throw new Error(r.status === 401 ? 'Reconnect Drive to finish sending your originals.' : 'Drive did not finish the upload. The original remains on this device.');
    if (f.id !== driveId || f.name !== name || !f.parents?.includes(folderId) || +f.size !== blob.size || f.mimeType !== blob.type || f.trashed)
      throw new Error('Drive returned an unexpected result. The original remains on this device.');
    return f;
  }
  return { active, reset, signIn, get, verifyFolder, reserveId, createFolder, upload };
}

function script(src) {
  return new Promise((resolve,reject) => {
    const s = document.createElement('script');
    const timer = setTimeout(() => reject(new Error('Google Drive setup timed out.')), 12000);
    s.src = src; s.async = true;
    s.onload = () => { clearTimeout(timer); resolve(); };
    s.onerror = () => { clearTimeout(timer); reject(new Error('Google Drive setup could not load.')); };
    document.head.append(s);
  });
}
let tools;
export function preloadDriveTools() {
  return tools ||= Promise.all([
    script('https://accounts.google.com/gsi/client'),
    script('https://apis.google.com/js/api.js').then(() => new Promise((resolve,reject) => {
      window.gapi.load('picker', { callback:resolve, onerror:reject, timeout:12000, ontimeout:reject });
    }))
  ]).catch(err => { tools = null; throw err; });
}
export function authorize(config) {
  return new Promise((resolve,reject) => {
    const fail = () => reject(new Error('Google Drive connection was cancelled or could not open.'));
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id:config.clientId,scope:SCOPE,include_granted_scopes:false,
      callback: res => res?.error ? fail() : resolve(res), error_callback:fail
    });
    client.requestAccessToken({prompt:''});
  });
}
export function chooseFolder(config, accessToken) {
  return new Promise((resolve,reject) => {
    const p = window.google.picker;
    const view = new p.DocsView(p.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true);
    new p.PickerBuilder().addView(view).setOAuthToken(accessToken).setDeveloperKey(config.pickerKey)
      .setAppId(config.projectNumber).setOrigin(location.origin).setTitle('Choose DCT → Spec Photos → Originals')
      .setCallback(data => {
        if (data.action === p.Action.PICKED && data.docs?.[0]) resolve(safeId(data.docs[0].id));
        else if (data.action === p.Action.CANCEL) reject(new Error('No Drive folder selected.'));
      }).build().setVisible(true);
  });
}
