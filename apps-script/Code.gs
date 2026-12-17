/**
 * Goa '26 photo uploader — Google Apps Script backend.
 * Runs inside YOUR Google account. Saves everything the website uploads into
 * Drive folder "Goa_2026", keeps an index (categories, people) in a Google Sheet
 * "Goa_2026 index" inside that folder, and only answers requests that carry the
 * trip passcode, which lives in Script properties (TRIP_PIN), never in this code.
 *
 * Deploy: Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone.
 */
const FOLDER_NAME = 'Goa_2026';
const INDEX_NAME = 'Goa_2026 index';
const ORIGIN = 'https://yashmishra20.github.io';          // the website allowed to upload
const COLS = ['id', 'name', 'mime', 'size', 'uploadedAt', 'uploader', 'category', 'people', 'faces', 'width', 'height', 'takenAt', 'hidden'];

/* ---------- run once from the editor (▶ setup) to create the folder + index ---------- */
function setup() {
  const f = folder_(), sh = indexSheet_(), pin = props_().getProperty('TRIP_PIN');
  Logger.log('Folder: ' + f.getUrl());
  Logger.log('Index sheet: ' + sh.getParent().getUrl());
  Logger.log(pin ? 'Passcode is set ✅' : '⚠️ Add TRIP_PIN in Project Settings → Script properties');
}

/* ---------- web app ---------- */
function doGet() { return out_({ ok: true, app: 'Goa_2026 uploader' }); }

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkPin_(req.pin);
    const fn = ACTIONS[req.action];
    if (!fn) throw new Error('Unknown action');
    return out_(Object.assign({ ok: true }, fn(req)));
  } catch (err) {
    return out_({ ok: false, error: String((err && err.message) || err) });
  }
}

const ACTIONS = {
  // check passcode + basic info
  ping: () => { const f = folder_(); return { folder: f.getName(), count: rows_().length }; },

  // start a resumable upload straight into Drive; the browser then sends the file in chunks
  start: (r) => {
    const size = Number(r.size) || 0;
    if (!r.name || !r.mime || !size) throw new Error('Missing file info');
    if (!/^(image|video)\//.test(r.mime)) throw new Error('Only photos and videos');
    const meta = { name: String(r.name).slice(0, 200), mimeType: r.mime, parents: [folder_().getId()] };
    const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size', {
      method: 'post', contentType: 'application/json; charset=UTF-8', payload: JSON.stringify(meta), muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': r.mime, 'X-Upload-Content-Length': String(size), Origin: ORIGIN }
    });
    if (res.getResponseCode() !== 200) throw new Error('Drive refused the upload (' + res.getResponseCode() + ')');
    const h = res.getAllHeaders(), loc = h.Location || h.location;
    if (!loc) throw new Error('No upload link from Drive');
    return { uploadUrl: loc };
  },

  // after upload: record category / people / faces; videos get an unguessable view link so they can play
  meta: (r) => {
    const file = inFolder_(r.id);
    if (/^video\//.test(file.getMimeType())) file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    upsert_(r.id, {
      id: r.id, name: file.getName(), mime: file.getMimeType(), size: file.getSize(), uploadedAt: new Date().toISOString(),
      uploader: clip_(r.uploader, 40), category: clip_(r.category, 40), people: JSON.stringify(r.people || []),
      faces: JSON.stringify(r.faces || []), width: r.width || '', height: r.height || '', takenAt: r.takenAt || '', hidden: ''
    }, true);
    return { saved: r.id };
  },

  // manual fixes: change category or people on a photo, or hide it from the website
  update: (r) => {
    inFolder_(r.id);
    const patch = {};
    if (r.category != null) patch.category = clip_(r.category, 40);
    if (r.people != null) patch.people = JSON.stringify(r.people);
    if (r.hidden != null) patch.hidden = r.hidden ? '1' : '';
    upsert_(r.id, patch, false);
    return { saved: r.id };
  },

  // everything the website needs to draw the albums
  list: () => ({ items: rows_().filter(x => !x.hidden).map(x => ({ id: x.id, name: x.name, mime: x.mime, size: x.size, uploadedAt: x.uploadedAt, uploader: x.uploader, category: x.category, people: parse_(x.people, []), faces: parse_(x.faces, []), width: x.width, height: x.height, takenAt: x.takenAt })) }),

  // private thumbnail (photos stay private: the script fetches it with your account)
  thumb: (r) => {
    const file = inFolder_(r.id), size = Math.min(1600, Math.max(200, Number(r.size) || 480));
    const meta = api_('https://www.googleapis.com/drive/v3/files/' + file.getId() + '?fields=thumbnailLink');
    if (!meta.thumbnailLink) return { data: null };
    const img = UrlFetchApp.fetch(meta.thumbnailLink.replace(/=s\d+$/, '=s' + size), { headers: auth_(), muteHttpExceptions: true });
    if (img.getResponseCode() !== 200) return { data: null };
    return { data: 'data:image/jpeg;base64,' + Utilities.base64Encode(img.getContent()) };
  },

  // full-size photo for the viewer / download (photos up to ~25 MB)
  full: (r) => {
    const file = inFolder_(r.id);
    if (!/^image\//.test(file.getMimeType())) return { videoUrl: 'https://drive.google.com/file/d/' + file.getId() + '/preview' };
    if (file.getSize() > 25 * 1024 * 1024) throw new Error('Too large to show here; open it in Drive');
    return { data: 'data:' + file.getMimeType() + ';base64,' + Utilities.base64Encode(file.getBlob().getBytes()), name: file.getName() };
  },

  // people (face) registry: [{name, descriptors:[[128 numbers], ...]}]
  people: () => ({ people: parse_(peopleCell_().getValue(), []) }),
  savePeople: (r) => {
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try { const json = JSON.stringify((r.people || []).slice(0, 30)); if (json.length > 45000) throw new Error('Too many faces saved'); peopleCell_().setValue(json); }
    finally { lock.releaseLock(); }
    return { saved: true };
  }
};

/* ---------- helpers ---------- */
function props_() { return PropertiesService.getScriptProperties(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function clip_(s, n) { return s == null ? '' : String(s).slice(0, n); }
function parse_(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
function auth_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }; }
function api_(url) { const r = UrlFetchApp.fetch(url, { headers: auth_(), muteHttpExceptions: true }); if (r.getResponseCode() !== 200) throw new Error('Drive error ' + r.getResponseCode()); return JSON.parse(r.getContentText()); }

function checkPin_(pin) {
  const want = props_().getProperty('TRIP_PIN');
  if (!want) throw new Error('Setup not finished: add TRIP_PIN in Script properties');
  if (String(pin || '') !== String(want)) { Utilities.sleep(800); throw new Error('Wrong passcode'); }
}

function folder_() {
  const p = props_(), id = p.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  const f = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
  p.setProperty('FOLDER_ID', f.getId());
  return f;
}

// only files inside Goa_2026 can be read or changed through this script
function inFolder_(id) {
  if (!id) throw new Error('Missing id');
  const file = DriveApp.getFileById(id), fid = folder_().getId(), parents = file.getParents();
  while (parents.hasNext()) if (parents.next().getId() === fid) return file;
  throw new Error('Not a Goa_2026 file');
}

function indexSheet_() {
  const p = props_(); let ss = null;
  const id = p.getProperty('INDEX_ID');
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) {} }
  if (!ss) {
    const it = folder_().getFilesByName(INDEX_NAME);
    ss = it.hasNext() ? SpreadsheetApp.open(it.next()) : SpreadsheetApp.create(INDEX_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(folder_());
    p.setProperty('INDEX_ID', ss.getId());
  }
  let sh = ss.getSheetByName('photos');
  if (!sh) { sh = ss.getSheets()[0]; sh.setName('photos'); sh.getRange(1, 1, 1, COLS.length).setValues([COLS]); sh.setFrozenRows(1); }
  if (!ss.getSheetByName('people')) ss.insertSheet('people').getRange('A1').setValue('[]');
  return sh;
}
function peopleCell_() { indexSheet_(); return SpreadsheetApp.openById(props_().getProperty('INDEX_ID')).getSheetByName('people').getRange('A1'); }

function rows_() {
  const sh = indexSheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, COLS.length).getValues().map(r => Object.fromEntries(COLS.map((c, i) => [c, r[i]])));
}

function upsert_(id, obj, create) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = indexSheet_(), n = sh.getLastRow() - 1;
    const ids = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(r => r[0]) : [];
    const at = ids.indexOf(id);
    if (at < 0) { if (!create) throw new Error('Unknown photo'); sh.appendRow(COLS.map(c => obj[c] == null ? '' : obj[c])); return; }
    const row = sh.getRange(at + 2, 1, 1, COLS.length), vals = row.getValues()[0];
    COLS.forEach((c, i) => { if (obj[c] != null) vals[i] = obj[c]; });
    row.setValues([vals]);
  } finally { lock.releaseLock(); }
}
