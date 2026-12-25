/**
 * Goa '26 photo server — Google Apps Script backend (version 6: live sync, activity, Videos folder, fast bulk delete, instant background sorting).
 * Runs inside YOUR Google account. Photos/videos live in Drive folder "Goa_2026"; an index
 * (album, faces, who uploaded) lives in the Google Sheet "Goa_2026 index" in that folder.
 * The website and Drive stay in sync both ways: delete on the site → Drive bin; delete or add
 * in Drive → the site follows. Only requests carrying the trip passcode are answered; the
 * passcode lives in Script properties (TRIP_PIN), never in this code.
 *
 * First deploy: Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone.
 * Updating:     paste this file → Save → Deploy → Manage deployments → ✏️ → Version: New version → Deploy
 *               (the web app link stays the same).
 */
const VERSION = 6;
const WORKER = 'https://api.github.com/repos/yashmishra20/goa-trip/actions/workflows/photo-worker.yml/dispatches';
const VIDEOS_NAME = 'Videos';                               // videos go to Goa_2026/Videos
const FOLDER_NAME = 'Goa_2026';
const INDEX_NAME = 'Goa_2026 index';
const ORIGIN = 'https://yashmishra20.github.io';          // the website allowed to upload
const COLS = ['id', 'name', 'mime', 'size', 'uploadedAt', 'uploader', 'category', 'people', 'faces', 'width', 'height', 'takenAt', 'hidden', 'ver'];
const EDITABLE = ['category', 'faces', 'width', 'height', 'takenAt', 'ver', 'uploader'];

/* ---------- run once from the editor (▶ setup) to create the folder + index ---------- */
function setup() {
  const f = folder_(), sh = indexSheet_(), pin = props_().getProperty('TRIP_PIN');
  Logger.log('Folder: ' + f.getUrl());
  Logger.log('Index sheet: ' + sh.getParent().getUrl());
  Logger.log(pin ? 'Passcode is set ✅' : '⚠️ Add TRIP_PIN in Project Settings → Script properties');
  Logger.log('Videos folder: ' + videos_().getUrl());
  Logger.log('Server version ' + VERSION);
}

/* ---------- web app ---------- */
function doGet() { return out_({ ok: true, app: 'Goa_2026 uploader', v: VERSION }); }

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    checkPin_(req.pin);
    const fn = ACTIONS[req.action];
    if (!fn) throw new Error('Unknown action');
    return out_(Object.assign({ ok: true, v: VERSION }, fn(req)));
  } catch (err) {
    return out_({ ok: false, v: VERSION, error: String((err && err.message) || err) });
  }
}

const ACTIONS = {
  ping: () => ({ folder: folder_().getName() }),

  // resumable upload sessions straight into Drive, several at once; the browser then sends the bytes
  startMany: (r) => {
    const files = (r.files || []).slice(0, 20), fid = folder_().getId(), vid = videos_().getId(), token = ScriptApp.getOAuthToken();
    const reqs = files.map(f => {
      const size = Number(f.size) || 0;
      if (!f.name || !f.mime || !size || !/^(image|video)\//.test(f.mime)) return null;
      return {
        url: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size',
        method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
        payload: JSON.stringify({ name: String(f.name).slice(0, 200), mimeType: f.mime, parents: [/^video\//.test(f.mime) ? vid : fid] }),
        headers: { Authorization: 'Bearer ' + token, 'X-Upload-Content-Type': f.mime, 'X-Upload-Content-Length': String(size), Origin: ORIGIN }
      };
    });
    const live = reqs.filter(Boolean), res = live.length ? UrlFetchApp.fetchAll(live) : [];
    let k = 0;
    return {
      urls: reqs.map(q => {
        if (!q) return null;
        const x = res[k++]; if (x.getResponseCode() !== 200) return null;
        const h = x.getAllHeaders(); return h.Location || h.location || null;
      })
    };
  },

  // save index rows: new uploads (with uploader/takenAt) and on-device results (album, faces, size)
  saveMany: (r) => {
    const items = (r.items || []).slice(0, 60);
    if (!items.length) return { saved: 0 };
    const byId = {};
    listFolder_().forEach(f => byId[f.id] = f);
    return withLock_(() => {
      const rows = rows_(), at = {};
      rows.forEach((x, i) => at[x.id] = i);
      let n = 0; const added = [];
      items.forEach(it => {
        const f = byId[it.id]; if (!f) return;                  // only files inside Goa_2026
        let row = rows[at[it.id]];
        if (!row) { row = fromDrive_(f); rows.push(row); at[it.id] = rows.length - 1; if (/^video\//.test(f.mimeType)) share_(f.id); }
        if (it.uploader && it.uploader !== 'Drive' && (!row.uploader || row.uploader === 'Drive')) added.push(it.id);   // a fresh upload from the site
        EDITABLE.forEach(c => { if (it[c] != null) row[c] = c === 'faces' ? clip_(JSON.stringify(it[c]), 49000) : clip_(it[c], 60); });
        n++;
      });
      writeRows_(rows);
      bump_(added.length ? { k: 'add', who: clip_(r.who || items[0].uploader, 40), dev: clip_(r.dev, 20), n: added.length, ids: added } : null);
      if (added.length) kickWorker_();
      return { saved: n };
    });
  },

  // everything the website needs; also syncs the index with what's really in the Drive folder
  list: () => {
    const byId = {}, files = listFolder_(), vid = videos_();
    files.forEach(f => { if (/^video\//.test(f.mimeType) && (f.parents || []).indexOf(vid.getId()) < 0) { try { DriveApp.getFileById(f.id).moveTo(vid); } catch (e) {} } });
    files.forEach(f => byId[f.id] = f);
    const rows = withLock_(() => {
      const old = rows_(), seen = {}, keep = [];
      let changed = false;
      let gone = 0; const fresh = [];
      old.forEach(x => { if (byId[x.id] && !seen[x.id]) { seen[x.id] = 1; keep.push(x); } else { changed = true; if (!seen[x.id]) gone++; } });   // deleted in Drive
      files.forEach(f => { if (!seen[f.id]) { keep.push(fromDrive_(f)); changed = true; if (/^video\//.test(f.mimeType)) share_(f.id); if (Date.now() - Date.parse(f.createdTime || 0) > 180000) fresh.push(f.id); } });  // added in Drive
      if (changed) {
        writeRows_(keep);
        bump_(fresh.length ? { k: 'drive', who: 'Google Drive', n: fresh.length, ids: fresh } : gone ? { k: 'drivedel', who: 'Google Drive', n: gone } : null);
        if (fresh.length) kickWorker_();
      }
      return keep;
    });
    return {
      items: rows.filter(x => !x.hidden).map(x => ({ id: x.id, name: x.name, mime: x.mime, size: Number(x.size) || 0, uploadedAt: x.uploadedAt, uploader: x.uploader, category: x.category, faces: parse_(x.faces, []), width: x.width, height: x.height, takenAt: x.takenAt, ver: Number(x.ver) || 0 })),
      groups: groups_()
    };
  },

  // delete on the website = move to the Drive bin (restorable for 30 days) + drop from the index
  delete: (r) => {
    const file = inFolder_(r.id);
    file.setTrashed(true);
    withLock_(() => { writeRows_(rows_().filter(x => x.id !== r.id)); bump_({ k: 'del', who: clip_(r.who, 40) || 'Someone', dev: clip_(r.dev, 20), n: 1 }); });
    return { deleted: r.id };
  },

  // delete many at once: all files go to the Drive bin in parallel, one index update
  deleteMany: (r) => {
    const ids = (r.ids || []).slice(0, 60), inFolder = {};
    listFolder_().forEach(f => inFolder[f.id] = 1);
    const ok = ids.filter(id => inFolder[id]);                 // anything else is already gone, or not ours
    const res = ok.length ? UrlFetchApp.fetchAll(ok.map(id => ({ url: 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id), method: 'patch', contentType: 'application/json', payload: JSON.stringify({ trashed: true }), headers: auth_(), muteHttpExceptions: true }))) : [];
    const done = ok.filter((id, i) => res[i].getResponseCode() === 200), failed = ok.filter((id, i) => res[i].getResponseCode() !== 200);
    withLock_(() => {
      const gone = {}; done.forEach(id => gone[id] = 1);
      writeRows_(rows_().filter(x => !gone[x.id]));
      bump_(done.length ? { k: 'del', who: clip_(r.who, 40) || 'Someone', dev: clip_(r.dev, 20), n: done.length } : null);
    });
    return { deleted: done, failed };
  },

  // private thumbnails for many photos at once (photos stay private: fetched with your account)
  thumbs: (r) => {
    const size = Math.min(1600, Math.max(200, Number(r.size) || 400)), want = {};
    (r.ids || []).slice(0, 16).forEach(id => want[id] = 1);
    const files = listFolder_(true).filter(f => want[f.id] && f.thumbnailLink);
    const res = files.length ? UrlFetchApp.fetchAll(files.map(f => ({ url: f.thumbnailLink.replace(/=s\d+$/, '=s' + size), headers: auth_(), muteHttpExceptions: true }))) : [];
    const data = {};
    files.forEach((f, i) => { if (res[i].getResponseCode() === 200) data[f.id] = 'data:image/jpeg;base64,' + Utilities.base64Encode(res[i].getContent()); });
    return { data };
  },
  thumb: (r) => { const d = ACTIONS.thumbs({ ids: [r.id], size: r.size }).data; return { data: d[r.id] || null }; },

  // full-size photo for download (photos up to ~25 MB); videos play through Drive's player
  full: (r) => {
    const file = inFolder_(r.id);
    if (!/^image\//.test(file.getMimeType())) return { videoUrl: 'https://drive.google.com/file/d/' + file.getId() + '/preview' };
    if (file.getSize() > 25 * 1024 * 1024) throw new Error('Too large to show here; open it in Drive');
    return { data: 'data:' + file.getMimeType() + ';base64,' + Utilities.base64Encode(file.getBlob().getBytes()), name: file.getName() };
  },

  // people groups: names, hidden groups, "not the same person" pairs (each face carries its group id)
  groups: () => ({ groups: groups_() }),
  saveGroups: (r) => withLock_(() => {
    const json = JSON.stringify(r.groups || {});
    if (json.length > 49000) throw new Error('Too many people saved');
    groupsCell_().setValue(json);
    bump_(null);
    return { saved: true };
  }),

  // cheap "anything new?" check every few seconds: a change counter + the recent activity feed
  poll: (r) => {
    const rev = Number(props_().getProperty('REV')) || 0;
    return Number(r.rev) === rev && !r.feed ? { rev } : { rev, feed: feed_() };
  }
};

/* ---------- wake the GitHub sorting worker right after new photos arrive (needs GH_TOKEN in Script properties) ---------- */
function kickWorker_() {
  const p = props_(), token = p.getProperty('GH_TOKEN');
  if (!token) return;
  const last = Number(p.getProperty('KICKED')) || 0;
  if (Date.now() - last < 30000) return;                 // at most every 30 s; the worker keeps going while photos keep coming
  p.setProperty('KICKED', String(Date.now()));
  try {
    UrlFetchApp.fetch(WORKER, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ ref: 'main' }), muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
  } catch (e) {}
}

/* ---------- live sync: change counter + activity feed ("Yash added 12 photos") ---------- */
function feedCell_() { const ss = spreadsheet_(); return (ss.getSheetByName('feed') || ss.insertSheet('feed')).getRange('A1'); }
function feed_() { return parse_(feedCell_().getValue(), []) || []; }
// call inside the script lock; ev = null just marks "something changed"
function bump_(ev) {
  const p = props_();
  p.setProperty('REV', String((Number(p.getProperty('REV')) || 0) + 1));
  if (!ev) return;
  const cell = feedCell_(), list = parse_(cell.getValue(), []) || [], now = Date.now(), last = list[0];
  ev.t = now;
  // keep one line per burst: same person, same action, within 10 minutes
  if (last && last.k === ev.k && last.who === ev.who && last.dev === ev.dev && now - last.t < 600000) {
    last.n += ev.n; last.t = now; last.ids = (last.ids || []).concat(ev.ids || []).slice(-40);
  } else list.unshift(ev);
  cell.setValue(JSON.stringify(list.slice(0, 25)));
}

/* ---------- helpers ---------- */
function props_() { return PropertiesService.getScriptProperties(); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function clip_(s, n) { return s == null ? '' : String(s).slice(0, n); }
function parse_(s, d) { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } }
function auth_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }; }
function withLock_(fn) { const l = LockService.getScriptLock(); l.waitLock(25000); try { return fn(); } finally { l.releaseLock(); } }
function share_(id) { try { DriveApp.getFileById(id).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {} }

function checkPin_(pin) {
  const want = props_().getProperty('TRIP_PIN');
  if (!want) throw new Error('Setup not finished: add TRIP_PIN in Script properties');
  if (String(pin || '') !== String(want)) { Utilities.sleep(800); throw new Error('Wrong passcode'); }
}

function videos_() {
  const p = props_(), id = p.getProperty('VIDEOS_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const root = folder_(), it = root.getFoldersByName(VIDEOS_NAME);
  const f = it.hasNext() ? it.next() : root.createFolder(VIDEOS_NAME);
  p.setProperty('VIDEOS_ID', f.getId());
  return f;
}
function folder_() {
  const p = props_(), id = p.getProperty('FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  const f = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
  p.setProperty('FOLDER_ID', f.getId());
  return f;
}

// every photo/video in Goa_2026 (not in the bin), straight from the Drive API
function listFolder_(withThumbs) {
  const fid = folder_().getId(), vid = videos_().getId(), out = [];
  const fields = 'nextPageToken,files(id,name,mimeType,size,createdTime,parents,imageMediaMetadata(width,height,time),videoMediaMetadata(width,height)' + (withThumbs ? ',thumbnailLink' : '') + ')';
  const q = encodeURIComponent("('" + fid + "' in parents or '" + vid + "' in parents) and trashed = false and (mimeType contains 'image/' or mimeType contains 'video/')");
  let page = '';
  do {
    const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files?pageSize=1000&q=' + q + '&fields=' + encodeURIComponent(fields) + (page ? '&pageToken=' + page : ''), { headers: auth_(), muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('Drive error ' + r.getResponseCode());
    const j = JSON.parse(r.getContentText());
    (j.files || []).forEach(f => out.push(f));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

// a new index row for a file that's in the folder (added through the site or straight in Drive)
function fromDrive_(f) {
  const m = f.imageMediaMetadata || f.videoMediaMetadata || {};
  let taken = '';
  const t = (f.imageMediaMetadata || {}).time;   // "2026:12:25 13:45:10" camera clock (IST on the trip)
  const x = t && t.match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
  if (x) taken = Date.UTC(+x[1], x[2] - 1, +x[3], +x[4], +x[5], +x[6]);
  return { id: f.id, name: f.name, mime: f.mimeType, size: f.size || '', uploadedAt: f.createdTime || new Date().toISOString(), uploader: 'Drive', category: '', people: '', faces: '[]', width: m.width || '', height: m.height || '', takenAt: taken, hidden: '', ver: 0 };
}

// only files inside Goa_2026 can be read or changed through this script
function inFolder_(id) {
  if (!id) throw new Error('Missing id');
  const file = DriveApp.getFileById(id), ok = [folder_().getId(), videos_().getId()], parents = file.getParents();
  while (parents.hasNext()) if (ok.indexOf(parents.next().getId()) >= 0) return file;
  throw new Error('Not a Goa_2026 file');
}

function spreadsheet_() {
  const p = props_(); let ss = null;
  const id = p.getProperty('INDEX_ID');
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) {} }
  if (!ss) {
    const it = folder_().getFilesByName(INDEX_NAME);
    ss = it.hasNext() ? SpreadsheetApp.open(it.next()) : SpreadsheetApp.create(INDEX_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(folder_());
    p.setProperty('INDEX_ID', ss.getId());
  }
  return ss;
}
function indexSheet_() {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName('photos');
  if (!sh) { sh = ss.getSheets()[0]; sh.setName('photos'); sh.setFrozenRows(1); }
  if (sh.getRange(1, 1, 1, COLS.length).getValues()[0].join() !== COLS.join()) {
    sh.getRange(1, 1, 1, COLS.length).setValues([COLS]);
    sh.getRange('L:L').setNumberFormat('@');      // takenAt stays a plain number, never a shifted date
  }
  return sh;
}
function groupsCell_() {
  const ss = spreadsheet_();
  return (ss.getSheetByName('groups') || ss.insertSheet('groups')).getRange('A1');
}
function groups_() { return parse_(groupsCell_().getValue(), {}) || {}; }

function rows_() {
  const sh = indexSheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, COLS.length).getValues().map(r => Object.fromEntries(COLS.map((c, i) => [c, r[i]])));
}
function writeRows_(rows) {
  const sh = indexSheet_(), old = Math.max(0, sh.getLastRow() - 1);
  if (rows.length) sh.getRange(2, 1, rows.length, COLS.length).setValues(rows.map(r => COLS.map(c => r[c] == null ? '' : r[c])));
  if (old > rows.length) sh.getRange(2 + rows.length, 1, old - rows.length, COLS.length).clearContent();
}
