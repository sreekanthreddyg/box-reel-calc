// ---- Page logic ----
var $ = function (id) { return document.getElementById(id); };
var PART_IDS = ['lin1', 'flu1', 'lin2', 'flu2', 'lin3', 'flu3'];
var PART_OPTIONS = [120, 150, 180, 200, 230, 250];
var DEFAULT_QTY = '1';
var DEFAULT_TOP = '150';
var DEFAULT_PART = '120';
var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
var XLSX_TYPES = [{ description: 'Excel workbook', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }];

var wb = null;          // open workbook (keeps any other sheets)
var entries = [];       // rows on the first sheet
var companies = [];     // rows on the Companies sheet
var products = [];      // rows on the Products sheet: { name, company }
var fileHandle = null;  // local file this page can write to (Chrome, Edge)
var localName = '';     // name of that local file ('' if none)
var fileName = '';
var dirty = false;      // unsaved changes
var editIndex = null;   // index of the entry being edited, or null when adding

function fmt(x) {
  if (x === null || x === undefined || !isFinite(x)) return '–';
  return (Math.round(x * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function say(text) { $('msg').textContent = text; }
function sayCompany(text) { $('cmsg').textContent = text; }
function sayProduct(text) { $('pmsg').textContent = text; }

// ---- Google Drive (keys are in src/config.js) ----
var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
var DRIVE_SETUP_MSG = 'Google Drive is not set up on this copy of the page. See the Google Drive setup guide at the bottom of the page.';
var drive = { token: null, tokenExpires: 0, tokenClient: null, fileId: null };

function driveConfigured() { return GOOGLE_CLIENT_ID !== ''; }

function loadScript(src) {
  return new Promise(function (resolve, reject) {
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = function () { reject(new Error('Could not load Google services. Check your internet connection.')); };
    document.head.appendChild(s);
  });
}

function driveSignIn() {
  return loadScript('https://accounts.google.com/gsi/client').then(function () {
    return new Promise(function (resolve, reject) {
      if (!drive.tokenClient) {
        drive.tokenClient = google.accounts.oauth2.initTokenClient({ client_id: GOOGLE_CLIENT_ID, scope: DRIVE_SCOPE, callback: function () {} });
      }
      drive.tokenClient.callback = function (resp) {
        if (resp.error) { reject(new Error('Google sign-in was not completed.')); return; }
        drive.token = resp.access_token;
        drive.tokenExpires = Date.now() + (Number(resp.expires_in) || 3600) * 1000 - 60000;
        resolve(drive.token);
      };
      drive.tokenClient.requestAccessToken({ prompt: drive.token ? '' : 'consent' });
    });
  });
}

function driveToken() {
  if (drive.token && Date.now() < drive.tokenExpires) return Promise.resolve(drive.token);
  return driveSignIn();
}

// Calls the Drive API with the signed-in token; signs in again once if the token has expired
async function driveFetch(url, options) {
  if (!navigator.onLine) throw new Error('You are offline.');
  var opts = Object.assign({}, options || {});
  opts.headers = Object.assign({}, opts.headers || {});
  opts.headers.Authorization = 'Bearer ' + await driveToken();
  var res = await fetch(url, opts);
  if (res.status === 401) {
    drive.token = null;
    opts.headers.Authorization = 'Bearer ' + await driveToken();
    res = await fetch(url, opts);
  }
  if (!res.ok) throw new Error('Google Drive returned an error (' + res.status + ').');
  return res;
}

// Lets the user choose an Excel file from their Drive
async function driveChooseFile() {
  if (GOOGLE_API_KEY === '') throw new Error('Add the Google API key (GOOGLE_API_KEY) to open files from Google Drive.');
  await driveToken();
  await loadScript('https://apis.google.com/js/api.js');
  await new Promise(function (resolve) { gapi.load('picker', resolve); });
  return new Promise(function (resolve) {
    var view = new google.picker.DocsView(google.picker.ViewId.DOCS).setMimeTypes(XLSX_MIME);
    // The project number (the start of the client ID) lets Drive grant this app access to the picked file
    var picker = new google.picker.PickerBuilder().addView(view).setOAuthToken(drive.token)
      .setDeveloperKey(GOOGLE_API_KEY).setAppId(GOOGLE_CLIENT_ID.split('-')[0])
      .setCallback(function (data) {
        if (data.action === google.picker.Action.PICKED) resolve(data.docs[0]);
        else if (data.action === google.picker.Action.CANCEL) resolve(null);
      }).build();
    picker.setVisible(true);
  });
}

// Saves the workbook to Drive: updates the open file, or creates a new one
async function driveSave(blob) {
  if (drive.fileId) {
    await driveFetch('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(drive.fileId) + '?uploadType=media',
      { method: 'PATCH', headers: { 'Content-Type': XLSX_MIME }, body: blob });
    return;
  }
  var boundary = 'boxreel' + Date.now();
  var meta = JSON.stringify({ name: fileName, mimeType: XLSX_MIME });
  var body = new Blob(['--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta +
    '\r\n--' + boundary + '\r\nContent-Type: ' + XLSX_MIME + '\r\n\r\n', blob, '\r\n--' + boundary + '--']);
  var res = await driveFetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
    { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: body });
  var json = await res.json();
  drive.fileId = json.id;
}

// ---- Companies and products ----
function companyByName(name) {
  for (var i = 0; i < companies.length; i++) if (companies[i].name === name) return companies[i];
  return null;
}

function entryCount(company, product) {
  return entries.filter(function (e) {
    return (company === undefined || e.company === company) && (product === undefined || e.product === product);
  }).length;
}

function productIndex(name, company) {
  for (var i = 0; i < products.length; i++) {
    if (products[i].name === name && products[i].company === company) return i;
  }
  return -1;
}

function sortProducts() {
  products.sort(function (a, b) { return a.name.localeCompare(b.name) || a.company.localeCompare(b.company); });
}

// Products already used in entries are added to the list, so older files keep working
function mergeProductsFromEntries() {
  entries.forEach(function (e) {
    if (e.product && productIndex(e.product, e.company) === -1) products.push({ name: e.product, company: e.company });
  });
  sortProducts();
}

// Company names from the Companies sheet, plus any used in entries or products
function companyNames() {
  var names = companies.map(function (c) { return c.name; });
  function add(n) { if (n && names.indexOf(n) === -1) names.push(n); }
  entries.forEach(function (e) { add(e.company); });
  products.forEach(function (p) { add(p.company); });
  return names.sort(function (a, b) { return a.localeCompare(b); });
}

function refreshCompanySelect() {
  var sel = $('pcompany');
  var keep = sel.value;
  var names = companyNames();
  sel.innerHTML = '<option value="">' + (names.length ? 'Select company' : 'Add a company first') + '</option>' +
    names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
  sel.value = names.indexOf(keep) !== -1 ? keep : '';
}

// The product chosen in the entry form, as { name, company }, or null
function selectedProduct() {
  var v = $('product').value;
  return v === '' ? null : (products[Number(v)] || null);
}

// Fills the product dropdown. keep is { name, company } to select, or omitted to keep the current choice.
function buildProductOptions(keep) {
  var cur = keep === undefined ? selectedProduct() : keep;
  var sel = $('product');
  sel.innerHTML = '<option value="">' + (products.length ? 'Select product' : 'No products yet. Add one in the Companies & products tab') + '</option>' +
    products.map(function (p, i) {
      return '<option value="' + i + '">' + esc(p.name) + ' (' + esc(p.company) + ')</option>';
    }).join('');
  var idx = cur ? productIndex(cur.name, cur.company) : -1;
  sel.value = idx >= 0 ? String(idx) : '';
}

// ---- Entry form ----
// Makes sure a dropdown has the value (rows saved with other values get an extra option)
function setSelect(id, value) {
  var sel = $(id);
  var found = Array.prototype.some.call(sel.options, function (o) { return o.value === value; });
  if (!found) sel.add(new Option(value, value));
  sel.value = value;
}

function fillPartOptions() {
  PART_IDS.forEach(function (p) {
    $(p).innerHTML = PART_OPTIONS.map(function (v) {
      return '<option value="' + v + '"' + (String(v) === DEFAULT_PART ? ' selected' : '') + '>' + v + '</option>';
    }).join('');
  });
}

function setParts(e) {
  PART_IDS.forEach(function (p) {
    if (e[p] == null) $(p).value = DEFAULT_PART;
    else setSelect(p, String(e[p]));
  });
}

function resetParts() {
  PART_IDS.forEach(function (p) { $(p).value = DEFAULT_PART; });
}

// Shows the liner and flute rows that the chosen number of ply needs
function applyPlyRows() {
  var ply = Number($('ply').value);
  $('row2').hidden = !(ply >= 5);
  $('row3').hidden = ply !== 7;
}

// A numeric field: null when empty, NaN when not a valid number of 0 or more
function parsedNum(id) {
  var s = $(id).value.trim();
  if (s === '') return null;
  var n = Number(s);
  return isFinite(n) && n >= 0 ? n : NaN;
}

// The entry from the form, or null while anything needed is missing or invalid
function readInputs() {
  var p = selectedProduct();
  if (!p) return null;
  var ply = Number($('ply').value);
  if (PLY_OPTIONS.indexOf(ply) === -1) return null;
  var L = parsedNum('len'), W = parsedNum('wid'), H = parsedNum('hgt');
  var T = parsedNum('top'), Q = parsedNum('qty');
  if ([L, W, H, T, Q].some(function (x) { return x === null || isNaN(x); }) || Q < 1) return null;
  var e = { company: p.company, product: p.name, L: L, W: W, H: H, T: T, Q: Q, ply: ply };
  var needed = ['lin1', 'flu1'].concat(ply >= 5 ? ['lin2', 'flu2'] : [], ply === 7 ? ['lin3', 'flu3'] : []);
  for (var i = 0; i < PART_IDS.length; i++) {
    var part = PART_IDS[i];
    if (needed.indexOf(part) === -1) { e[part] = null; continue; }
    var x = parsedNum(part);
    if (x === null || isNaN(x)) return null;
    e[part] = x;
  }
  e.R = partsOk(e) ? restFromParts(e) : null;
  return e;
}

function nextSl() {
  var max = 0;
  entries.forEach(function (e) { if (e.sl > max) max = e.sl; });
  return max + 1;
}

function setResults(c) {
  var ids = { r_lw: c && c.lw, r_dockle: c && c.dockle, r_cut: c && c.cut, r_restonly: c && c.rest,
    r_rest: c && c.restTotal, r_gsm: c && c.gsm, r_box: c && c.box, r_reelreg: c && c.reelReg, r_reelw: c && c.reelW };
  for (var id in ids) $(id).textContent = fmt(ids[id]);
}

function setEditing(on) {
  $('addBtn').textContent = on ? 'Save changes' : 'Add entry';
  $('cancelBtn').hidden = !on;
}

// Recalculate the results from the form values; runs on every change
function update() {
  applyPlyRows();
  var p = selectedProduct();
  $('company').value = p ? p.company : '';
  var v = readInputs();
  setResults(v ? calc(v) : null);
  $('r_top').textContent = fmt(v ? v.T : null);
  $('addBtn').disabled = !(v && wb);
}

// Clears the entry fields (not the product choice) back to their defaults
function resetEntryFields() {
  ['ply', 'len', 'wid', 'hgt'].forEach(function (f) { $(f).value = ''; });
  resetParts();
  $('top').value = DEFAULT_TOP;
  $('qty').value = DEFAULT_QTY;
  say('');
  update();
}

// Fills the form from the last entry with this company and product
function fillFromProduct(p) {
  var found = null;
  for (var i = entries.length - 1; i >= 0; i--) {
    if (entries[i].company === p.company && entries[i].product === p.name) { found = entries[i]; break; }
  }
  if (!found) return;
  $('len').value = String(found.L);
  $('wid').value = String(found.W);
  $('hgt').value = String(found.H);
  $('ply').value = String(found.ply);
  setSelect('top', String(found.T));
  setParts(found);
  $('qty').value = found.Q >= 1 ? String(found.Q) : DEFAULT_QTY;
  say('Filled in the values from the last entry for ' + p.name + '.');
}

function fillFromEntry(e) {
  buildProductOptions({ name: e.product, company: e.company });
  $('ply').value = String(e.ply);
  setSelect('top', String(e.T));
  setParts(e);
  $('qty').value = e.Q >= 1 ? String(e.Q) : DEFAULT_QTY;
}

// ---- Files ----
function fileStatus() {
  var net = navigator.onLine ? 'online' : 'offline';
  if (!wb) return 'No file open. You are ' + net + '.';
  var where;
  if (drive.fileId && localName) where = 'Google Drive and ' + localName;
  else if (drive.fileId) where = 'Google Drive only';
  else where = localName || 'this device (no local file linked)';
  return (fileName || 'New workbook') + ' on ' + where + ' · ' + entries.length + ' entr' + (entries.length === 1 ? 'y' : 'ies') +
    ' · ' + companies.length + ' compan' + (companies.length === 1 ? 'y' : 'ies') +
    ' · ' + products.length + ' product' + (products.length === 1 ? '' : 's') +
    (dirty ? ' · unsaved changes' : ' · saved') + ' · ' + net;
}

function renderCompanies() {
  $('companyRows').innerHTML = companies.map(function (c, i) {
    return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.address) + '</td><td>' + esc(c.shipping || '') +
      '</td><td>' + esc(c.gst) + '</td><td>' + esc(c.phone) +
      '</td><td><button type="button" data-cdel="' + i + '">Remove</button></td></tr>';
  }).join('');
  $('ccount').textContent = companies.length;
  $('companyEmpty').style.display = companies.length ? 'none' : 'block';
  $('companyEmpty').textContent = wb ? 'No companies yet. Add one with the form on the left.'
    : 'Open a file or start a new one to add companies.';
}

function renderProducts() {
  $('productRows').innerHTML = products.map(function (p, i) {
    return '<tr><td>' + esc(p.name) + '</td><td>' + esc(p.company) +
      '</td><td><button type="button" data-pdel="' + i + '">Remove</button></td></tr>';
  }).join('');
  $('pcount').textContent = products.length;
  $('productEmpty').style.display = products.length ? 'none' : 'block';
  $('productEmpty').textContent = wb ? 'No products yet. Add one with the form on the left.'
    : 'Open a file or start a new one to add products.';
}

function render() {
  var q = $('filter').value.trim().toLowerCase();
  var list = entries.map(function (e, i) { return { e: e, i: i }; }).filter(function (x) {
    return !q || (x.e.company + ' ' + x.e.product).toLowerCase().indexOf(q) !== -1;
  });
  $('rows').innerHTML = list.map(function (x) {
    var r = x.e, c = calc(r);
    var cells = [r.company, r.product, r.L, r.W, r.H, c.lw, c.dockle, c.cut, r.ply, r.T,
      r.lin1, r.flu1, r.lin2, r.flu2, r.lin3, r.flu3, c.rest, c.restTotal, c.gsm, c.box, c.reelReg, c.reelW, r.Q];
    var tds = cells.map(function (val, j) {
      if (val === null || val === undefined) return '<td></td>';
      return '<td>' + (j === 0 || j === 1 ? esc(val) : esc(fmt(val))) + '</td>';
    }).join('');
    return '<tr' + (x.i === editIndex ? ' class="editing"' : '') + '>' + tds +
      '<td><button type="button" data-edit="' + x.i + '">Edit</button> ' +
      '<button type="button" data-i="' + x.i + '">Remove</button></td></tr>';
  }).join('');
  $('empty').style.display = list.length ? 'none' : 'block';
  $('empty').textContent = !wb ? 'Open an Excel file or start a new one to begin.'
    : (entries.length ? 'No entries match the filter.' : 'No entries yet. Fill in the form and choose "Add entry".');
  $('count').textContent = list.length === entries.length ? entries.length : list.length + ' of ' + entries.length;
  $('fileInfo').textContent = fileStatus();
  $('saveBtn').disabled = !wb;
  $('driveSaveBtn').disabled = !wb;
  $('fields').disabled = !wb;
  $('cfields').disabled = !wb;
  $('pfields').disabled = !wb;
  buildProductOptions();
  refreshCompanySelect();
  renderCompanies();
  renderProducts();
  update();
}

function afterChange() {
  render();
}

function confirmDiscard() {
  return !dirty || window.confirm('You have unsaved changes. Discard them?');
}

async function loadBuffer(buf, name, handle, driveId) {
  try {
    var book = XLSX.read(new Uint8Array(buf), { type: 'array' });
    var res = readEntries(book);
    var comp = readCompanies(book);
    var prod = readProducts(book);
    wb = book;
    entries = res.entries;
    companies = comp.companies;
    products = prod.products;
    mergeProductsFromEntries();
    fileHandle = handle || null;
    localName = handle ? handle.name : '';
    drive.fileId = driveId || null;
    fileName = name;
    dirty = false;
    editIndex = null;
    setEditing(false);
    if (entries.length) fillFromEntry(entries[entries.length - 1]);
    var notes = [];
    if (res.skipped) notes.push(res.skipped + ' entry row(s) with missing values were skipped');
    if (comp.skipped) notes.push(comp.skipped + ' company row(s) missing details were skipped');
    if (prod.skipped) notes.push(prod.skipped + ' product row(s) missing a company were skipped');
    var dups = countDuplicateRows(entries);
    if (dups) notes.push(dups + ' duplicate row(s) found in the file');
    say(notes.length ? notes.join('. ') + '.' : 'Opened ' + name + '.');
    afterChange();
  } catch (err) {
    say('Could not open this file. ' + err.message);
  }
}

async function loadFile(file, handle) {
  var buf;
  try { buf = await file.arrayBuffer(); } catch (err) { say('Could not read this file.'); return; }
  return loadBuffer(buf, file.name, handle, null);
}

async function openFile() {
  if (!confirmDiscard()) return;
  if (window.showOpenFilePicker) {
    try {
      var handles = await window.showOpenFilePicker({ types: XLSX_TYPES, multiple: false });
      var file = await handles[0].getFile();
      await loadFile(file, handles[0]);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      // The browser does not allow its file picker here; use the standard file box instead
    }
  }
  $('fileInput').click();
}

async function openFromDrive() {
  if (!confirmDiscard()) return;
  if (!driveConfigured()) { say(DRIVE_SETUP_MSG); return; }
  try {
    var doc = await driveChooseFile();
    if (!doc) return;
    say('Opening ' + doc.name + ' from Google Drive...');
    var res = await driveFetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(doc.id) + '?alt=media');
    await loadBuffer(await res.arrayBuffer(), doc.name, null, doc.id);
  } catch (err) {
    say('Could not open from Google Drive. ' + err.message);
  }
}

function newFile() {
  if (!confirmDiscard()) return;
  wb = newWorkbook();
  entries = [];
  companies = [];
  products = [];
  fileHandle = null;
  localName = '';
  drive.fileId = null;
  fileName = 'box-reel-data.xlsx';
  dirty = false;
  clearForm();
  say('New workbook started. Add companies and products, then enter boxes.');
  afterChange();
}

function download(blob, name) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// Writes are queued so that quick successive saves never overlap
var writeQueue = Promise.resolve();
function queueWrite(task) {
  writeQueue = writeQueue.then(task, task);
  return writeQueue;
}

function buildBlob() {
  applyEntries(wb, entries, companies, products);
  return new Blob([writeBytes(wb)], { type: XLSX_MIME });
}

// Saves to Google Drive (when a Drive file is open, or createDrive is set) and to the local Excel file.
// Returns what was saved: { drive, local, cancelled, error }.
async function writeToFile(allowPicker, createDrive) {
  var blob = buildBlob();
  var out = { drive: false, local: false, cancelled: false, error: '' };
  if (drive.fileId || createDrive) {
    if (!navigator.onLine) throw new Error('You are offline. Changes stay on this page; choose Save when you are back online.');
    await driveSave(blob);
    out.drive = true;
  }
  if (!fileHandle && allowPicker && window.showSaveFilePicker) {
    try {
      fileHandle = await window.showSaveFilePicker({ suggestedName: localName || fileName, types: XLSX_TYPES });
      localName = fileHandle.name;
      if (!drive.fileId) fileName = fileHandle.name;
    } catch (err) {
      fileHandle = null;
      if (err && err.name === 'AbortError') out.cancelled = true; else out.error = err.message;
    }
  }
  if (fileHandle) {
    try {
      var w = await fileHandle.createWritable();
      await w.write(blob);
      await w.close();
      out.local = true;
    } catch (err) {
      fileHandle = null;
      out.error = err.message;
    }
  }
  if (out.drive || out.local) dirty = false;
  return out;
}

// Text that says where a save went, and what is still missing
function describeSave(r) {
  var where = [];
  if (r.drive) where.push('Google Drive');
  if (r.local) where.push(localName || 'your Excel file');
  var msg = 'Saved to ' + where.join(' and ') + '.';
  if (!r.local) {
    if (r.cancelled) msg += ' This device file was not saved. Choose Save to Excel and pick a file to keep a local copy.';
    else if (r.error) msg += ' The local file could not be saved (' + r.error + ').';
    else msg += ' Choose Save to Excel to pick a local file too.';
  }
  return msg;
}

// Manual Save button: writes to Google Drive and the local file. Saves a copy only when neither is possible.
function saveFile() {
  if (!wb) return;
  queueWrite(async function () {
    try {
      var r = await writeToFile(true, false);
      if (!r.drive && !r.local) {
        if (r.cancelled) {
          say('Save cancelled.');
        } else {
          download(buildBlob(), fileName);
          dirty = false;
          say('Saved a copy as ' + fileName + ' in your Downloads folder. Replace your Excel file with it.');
        }
      } else {
        say(describeSave(r));
      }
    } catch (err) {
      say('Could not save. ' + err.message);
    }
    render();
  });
}

// Used after adding an entry, company or product: saves without asking the user
function autoSave(successText) {
  queueWrite(async function () {
    try {
      var r = await writeToFile(false, false);
      if (r.drive || r.local) say(successText + ' ' + describeSave(r));
      else say(successText + ' Click Save to Excel to choose where to save the file.');
    } catch (err) {
      say(successText + ' Could not save (' + err.message + '). Click Save to Excel to try again.');
    }
    render();
  });
}

function saveToDrive() {
  if (!wb) return;
  if (!driveConfigured()) { say(DRIVE_SETUP_MSG); return; }
  queueWrite(async function () {
    try {
      var r = await writeToFile(true, true);
      say(describeSave(r));
    } catch (err) {
      say('Could not save to Google Drive. ' + err.message);
    }
    render();
  });
}

// ---- Entries ----
// Values that make two rows the same item
function rowKey(e) {
  return [e.company, e.product, e.L, e.W, e.H, e.T, e.R, e.ply, e.Q, e.lin1, e.flu1, e.lin2, e.flu2, e.lin3, e.flu3]
    .map(String).join('|').toLowerCase();
}

// Rows of the same company and product (case ignored)
function sameItemRows(v) {
  var c = String(v.company).toLowerCase(), p = String(v.product).trim().toLowerCase();
  return entries.filter(function (e) {
    return String(e.company).toLowerCase() === c && String(e.product).trim().toLowerCase() === p;
  });
}

function countDuplicateRows(list) {
  var seen = {}, dups = 0;
  list.forEach(function (e) {
    var k = rowKey(e);
    if (seen[k]) dups++; else seen[k] = true;
  });
  return dups;
}

function nextEntryLabel() { return 'the entry'; }

function addEntry(ev) {
  ev.preventDefault();
  if (!wb) return;
  var v = readInputs();
  if (!v) {
    say('Choose a product and fill in every field, with QTY REG of 1 or more, NO OF PLY chosen and the LINER and FLUTE values for that ply.');
    return;
  }
  if (editIndex !== null) {
    var sl = entries[editIndex].sl;
    entries[editIndex] = Object.assign({ sl: sl }, v);
    editIndex = null;
    setEditing(false);
    dirty = true;
    say('Updated ' + nextEntryLabel() + '. Choose Save to Excel to write the change to the file.');
    render();
    return;
  }
  var exactIndex = entries.findIndex(function (e) { return rowKey(e) === rowKey(v); });
  if (exactIndex !== -1) {
    say('This exact entry already exists (entry ' + (exactIndex + 1) + ' in the table). Not added. Use Edit on that entry to change it.');
    return;
  }
  var same = sameItemRows(v);
  if (same.length && !window.confirm('This product already has an entry for ' + v.product + ' (' + v.company +
      ') with different values. Add this as another entry?')) {
    say('Not added. This product already has an entry with these values.');
    return;
  }
  v.sl = nextSl();
  entries.push(v);
  dirty = true;
  ['len', 'wid', 'hgt'].forEach(function (f) { $(f).value = ''; });   // product, ply, parts, top and qty carry over
  autoSave('Added the entry.');
  $('len').focus();
}

function startEdit(i) {
  var e = entries[i];
  editIndex = i;
  fillFromEntry(e);
  $('len').value = String(e.L);
  $('wid').value = String(e.W);
  $('hgt').value = String(e.H);
  setEditing(true);
  say('Editing an entry. Results update as you change values.');
  render();
  $('len').focus();
}

function cancelEdit() {
  editIndex = null;
  setEditing(false);
  clearForm();
  say('Edit cancelled.');
}

function clearForm() {
  ['ply', 'len', 'wid', 'hgt'].forEach(function (f) { $(f).value = ''; });
  resetParts();
  $('top').value = DEFAULT_TOP;
  $('qty').value = DEFAULT_QTY;
  buildProductOptions('');
  editIndex = null;
  setEditing(false);
  update();
}

function removeEntry(i) {
  entries.splice(i, 1);
  if (editIndex !== null) {
    if (editIndex === i) cancelEdit();
    else if (editIndex > i) editIndex--;
  }
  dirty = true;
  say('Entry removed. Choose Save to Excel to keep the change.');
  render();
}

// ---- Companies ----
function addCompany(ev) {
  ev.preventDefault();
  if (!wb) return;
  var name = $('cname').value.trim();
  var addr = $('caddr').value.trim();
  var shipping = $('cship').value.trim();
  var gst = $('cgst').value.trim().toUpperCase();
  var phone = $('cphone').value.trim();
  if (!name || !addr || !gst || !phone) { sayCompany('All four fields are required: company name, address, GST NO and PHONE NO.'); return; }
  if (!/^[0-9A-Z]{15}$/.test(gst)) { sayCompany('GST NO must be 15 letters or digits.'); return; }
  if (phone.replace(/\D/g, '').length < 10) { sayCompany('PHONE NO must have at least 10 digits.'); return; }
  var lower = name.toLowerCase();
  if (companies.some(function (c) { return c.name.toLowerCase() === lower; })) {
    sayCompany('A company named "' + name + '" already exists.'); return;
  }
  // A name already used in entries or products (without details) can get details, but only with the same spelling
  var spelled = companyNames().filter(function (n) { return n.toLowerCase() === lower && n !== name; });
  if (spelled.length) { sayCompany('Use the existing spelling "' + spelled[0] + '" for this company.'); return; }
  companies.push({ name: name, address: addr, gst: gst, phone: phone, shipping: shipping });
  companies.sort(function (a, b) { return a.name.localeCompare(b.name); });
  dirty = true;
  ['cname', 'caddr', 'cship', 'cgst', 'cphone'].forEach(function (f) { $(f).value = ''; });
  sayCompany('');
  render();
  autoSave('Added company ' + name + '.');
}

function removeCompany(i) {
  var name = companies[i].name;
  var used = entryCount(name) + products.filter(function (p) { return p.company === name; }).length;
  if (used) {
    sayCompany('"' + name + '" is used by ' + used + ' entr' + (used === 1 ? 'y' : 'ies') + ' or product(s). Remove those first.');
    return;
  }
  companies.splice(i, 1);
  dirty = true;
  sayCompany('');
  say('Removed company ' + name + '.');
  render();
}

// ---- Products ----
function addProduct(ev) {
  ev.preventDefault();
  if (!wb) return;
  var name = $('pname').value.trim();
  var company = $('pcompany').value;
  if (!name || !company) { sayProduct('Enter a product name and choose its company.'); return; }
  if (productIndex(name, company) !== -1) { sayProduct('"' + name + '" already exists for ' + company + '.'); return; }
  var keep = selectedProduct();
  products.push({ name: name, company: company });
  sortProducts();
  dirty = true;
  $('pname').value = '';
  sayProduct('');
  buildProductOptions(keep);
  render();
  autoSave('Added product ' + name + ' for ' + company + '.');
}

function removeProduct(i) {
  var p = products[i];
  var used = entryCount(p.company, p.name);
  if (used) {
    sayProduct('"' + p.name + '" has ' + used + ' entr' + (used === 1 ? 'y' : 'ies') + '. Remove those entries first.');
    return;
  }
  var keep = selectedProduct();   // keep the same product selected after the list shifts
  products.splice(i, 1);
  dirty = true;
  sayProduct('');
  say('Removed product ' + p.name + '.');
  buildProductOptions(keep);
  render();
}

// ---- Tabs ----
function showTab(name) {
  $('tabEntry').hidden = name !== 'entry';
  $('tabMasters').hidden = name !== 'masters';
  $('tabCalc').hidden = name !== 'calc';
  document.querySelectorAll('[data-tab]').forEach(function (b) {
    b.setAttribute('aria-selected', String(b.dataset.tab === name));
  });
}

window.addEventListener('beforeunload', function (e) {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

$('openBtn').addEventListener('click', openFile);
$('driveOpenBtn').addEventListener('click', openFromDrive);
$('newBtn').addEventListener('click', newFile);
$('saveBtn').addEventListener('click', saveFile);
$('driveSaveBtn').addEventListener('click', saveToDrive);
$('fileInput').addEventListener('change', function (e) {
  var f = e.target.files[0];
  if (f) loadFile(f, null);
  e.target.value = '';
});
window.addEventListener('online', render);
window.addEventListener('offline', render);

$('entryForm').addEventListener('input', update);
$('entryForm').addEventListener('change', update);
$('entryForm').addEventListener('submit', addEntry);
$('clearBtn').addEventListener('click', clearForm);
$('cancelBtn').addEventListener('click', cancelEdit);
$('filter').addEventListener('input', render);
$('rows').addEventListener('click', function (e) {
  var edit = e.target.closest('button[data-edit]');
  if (edit) { startEdit(Number(edit.dataset.edit)); return; }
  var rem = e.target.closest('button[data-i]');
  if (rem) removeEntry(Number(rem.dataset.i));
});
$('product').addEventListener('change', function () {
  var p = selectedProduct();
  resetEntryFields();
  if (p) fillFromProduct(p);
  update();
});

$('companyForm').addEventListener('submit', addCompany);
$('companyRows').addEventListener('click', function (e) {
  var b = e.target.closest('button[data-cdel]');
  if (b) removeCompany(Number(b.dataset.cdel));
});
$('productForm').addEventListener('submit', addProduct);
$('productRows').addEventListener('click', function (e) {
  var b = e.target.closest('button[data-pdel]');
  if (b) removeProduct(Number(b.dataset.pdel));
});

document.querySelectorAll('[data-tab]').forEach(function (b) {
  b.addEventListener('click', function () { showTab(b.dataset.tab); });
});

fillPartOptions();
resetParts();
$('top').value = DEFAULT_TOP;
$('qty').value = DEFAULT_QTY;
showTab('entry');
render();
