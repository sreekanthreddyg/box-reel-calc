// ---- Page logic ----
var $ = function (id) { return document.getElementById(id); };
var PART_IDS = ['lin1', 'flu1', 'lin2', 'flu2', 'lin3', 'flu3'];
var DEFAULT_QTY = '1';
var DEFAULT_TOP = '150';
var DEFAULT_PART = '120';
var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
var XLSX_TYPES = [{ description: 'Excel workbook', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }];

var wb = null;          // open workbook (keeps any other sheets)
var entries = [];       // rows on the first sheet
var companies = [];     // rows on the Companies sheet
var fileHandle = null;  // set when the browser gives us the file itself (Chrome, Edge)
var fileName = '';
var localName = '';      // name of the local file this page can write to ('' if none)
var dirty = false;      // unsaved changes
var editIndex = null;   // index of the row being edited, or null when adding
var savedCopy = false;
var undoActions = [];
var undoTimeout = null;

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

// ---- Companies ----
function companyByName(name) {
  for (var i = 0; i < companies.length; i++) if (companies[i].name === name) return companies[i];
  return null;
}

function usageCount(name) {
  return entries.filter(function (e) { return e.company === name; }).length;
}

// Company names from the Companies sheet, plus any names already used in entries
function companyNames() {
  var names = companies.map(function (c) { return c.name; });
  entries.forEach(function (e) { if (e.company && names.indexOf(e.company) === -1) names.push(e.company); });
  return names;
}

function refreshCompanyOptions(selected) {
  var sel = $('company');
  var names = companyNames();
  var keep = selected !== undefined ? selected : sel.value;
  sel.innerHTML = '<option value="">' + (names.length ? 'Select company' : 'Add a company first') + '</option>' +
    names.map(function (n) { return '<option value="' + esc(n) + '">' + esc(n) + '</option>'; }).join('');
  sel.value = names.indexOf(keep) !== -1 ? keep : '';
}

// ---- Products ----
function productsFor(company) {
  var seen = {}, list = [];
  entries.forEach(function (e) {
    if (e.company === company && e.product && !seen[e.product]) { seen[e.product] = true; list.push(e.product); }
  });
  return list.sort(function (a, b) { return a.localeCompare(b); });
}

function buildProducts(company, selected) {
  var sel = $('product');
  var list = company ? productsFor(company) : [];
  var keep = selected !== undefined ? selected : sel.value;
  if (!company || (keep !== '__new__' && list.indexOf(keep) === -1)) keep = '';
  sel.innerHTML = '<option value="">' + (!company ? 'Select company first' : (list.length ? 'Select product' : 'No products yet')) + '</option>' +
    list.map(function (p) { return '<option value="' + esc(p) + '">' + esc(p) + '</option>'; }).join('') +
    (company ? '<option value="__new__">+ New product</option>' : '');
  sel.value = keep;
  sel.disabled = !company;
  $('productNew').hidden = keep !== '__new__';
  $('productNew').required = keep === '__new__';
}

function productValue() {
  var sel = $('product');
  return sel.value === '__new__' ? $('productNew').value.trim() : sel.value;
}

// ---- Form helpers ----
// Makes sure a dropdown has the value (rows saved with other values get an extra option)
function setSelect(id, value) {
  var sel = $(id);
  var found = Array.prototype.some.call(sel.options, function (o) { return o.value === value; });
  if (!found) sel.add(new Option(value, value));
  sel.value = value;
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
  var company = $('company').value;
  if (!company) return null;
  var product = productValue();
  if (!product) return null;
  var ply = Number($('ply').value);
  if (PLY_OPTIONS.indexOf(ply) === -1) return null;
  var L = parsedNum('len'), W = parsedNum('wid'), H = parsedNum('hgt');
  var T = parsedNum('top'), Q = parsedNum('qty');
  if ([L, W, H, T, Q].some(function (x) { return x === null || isNaN(x); }) || Q < 1) return null;
  var e = { company: company, product: product, L: L, W: W, H: H, T: T, Q: Q, ply: ply };
  var needed = ['lin1', 'flu1'].concat(ply >= 5 ? ['lin2', 'flu2'] : [], ply === 7 ? ['lin3', 'flu3'] : []);
  for (var i = 0; i < PART_IDS.length; i++) {
    var p = PART_IDS[i];
    if (needed.indexOf(p) === -1) { e[p] = null; continue; }
    var x = parsedNum(p);
    if (x === null || isNaN(x)) return null;
    e[p] = x;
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
  var v = readInputs();
  setResults(v ? calc(v) : null);
  $('r_top').textContent = fmt(v ? v.T : null);
  $('addBtn').disabled = !wb;
}

function fileStatus() {
  var net = navigator.onLine ? 'online' : 'offline';
  if (!wb) return 'No file open. You are ' + net + '.';
  var where;
  if (drive.fileId && localName) where = 'Google Drive and ' + localName;
  else if (drive.fileId) where = 'Google Drive only';
  else where = localName || 'this device (no local file linked)';
  return (fileName || 'New workbook') + ' on ' + where + ' · ' + entries.length + ' entr' + (entries.length === 1 ? 'y' : 'ies') +
    ' · ' + companies.length + ' compan' + (companies.length === 1 ? 'y' : 'ies') +
    ' · ' + net;
}

function saveStatus() {
  if (!wb) return { text: 'No workbook open', className: 'not-saved' };
  if (dirty) return { text: 'Unsaved changes', className: 'unsaved' };
  if (fileHandle && drive.fileId) return { text: 'Saved to Excel and Drive', className: 'saved' };
  if (fileHandle) return { text: 'Saved to Excel', className: 'saved' };
  if (drive.fileId) return { text: 'Saved to Google Drive', className: 'saved' };
  if (savedCopy) return { text: 'Saved copy downloaded', className: 'saved' };
  if (fileName && fileName !== 'box-reel-data.xlsx') return { text: 'Loaded; save edits manually', className: 'not-saved' };
  return { text: 'Not saved to a file', className: 'not-saved' };
}

function applyColumnVisibility() {
  $('columnOptions').querySelectorAll('[data-column-toggle]').forEach(function (toggle) {
    document.querySelectorAll('[data-column="' + toggle.dataset.columnToggle + '"]').forEach(function (cell) {
      cell.hidden = !toggle.checked;
    });
  });
}

function render() {
  var q = $('filter').value.trim().toLowerCase();
  var list = entries.map(function (e, i) { return { e: e, i: i }; }).filter(function (x) {
    return !q || (x.e.company + ' ' + x.e.product).toLowerCase().indexOf(q) !== -1;
  });
  $('rows').innerHTML = list.map(function (x) {
    var r = x.e, c = calc(r);
    var columns = ['company', 'product', 'length', 'width', 'height', 'lw', 'dockle', 'cut', 'ply', 'top',
      'lin1', 'flu1', 'lin2', 'flu2', 'lin3', 'flu3', 'rest', 'restTotal', 'gsm', 'box', 'reelReg', 'reelW', 'qty'];
    var cells = [r.company, r.product, r.L, r.W, r.H, c.lw, c.dockle, c.cut, r.ply, r.T,
      r.lin1, r.flu1, r.lin2, r.flu2, r.lin3, r.flu3, c.rest, c.restTotal, c.gsm, c.box, c.reelReg, c.reelW, r.Q];
    var tds = cells.map(function (val, j) {
      var text = val === null || val === undefined ? '' : (j === 0 || j === 1 ? esc(val) : esc(fmt(val)));
      var title = j < 2 && val != null ? ' title="' + esc(val) + '"' : '';
      return '<td data-column="' + columns[j] + '"' + title + '>' + text + '</td>';
    }).join('');
    return '<tr' + (x.i === editIndex ? ' class="editing"' : '') + '>' + tds +
      '<td><button type="button" data-edit="' + x.i + '">Edit</button> ' +
      '<button type="button" data-i="' + x.i + '">Remove</button></td></tr>';
  }).join('');
  $('empty').style.display = list.length ? 'none' : 'block';
  $('empty').textContent = !wb ? 'Open an Excel file or start a new one to begin.'
    : (entries.length ? 'No entries match the filter.' : 'No entries yet. Fill in the form and choose "Add entry".');
  $('count').textContent = list.length === entries.length ? entries.length : list.length + ' of ' + entries.length;
  applyColumnVisibility();
  $('fileInfo').textContent = fileStatus();
  var status = saveStatus();
  $('saveStatus').textContent = status.text;
  $('saveStatus').className = 'status-badge ' + status.className;
  $('saveBtn').disabled = !wb;
  $('driveSaveBtn').disabled = !wb;
  $('fields').disabled = !wb;
  $('cfields').disabled = !wb;
  document.querySelectorAll('[data-open-company]').forEach(function (b) { b.disabled = !wb; });
  buildProducts($('company').value);
  update();
}

function renderCompanies() {
  var q = $('companyFilter').value.trim().toLowerCase();
  var list = companies.map(function (c, i) { return { company: c, index: i }; }).filter(function (x) {
    var c = x.company;
    return !q || [c.name, c.address, c.shipping, c.gst, c.phone].join(' ').toLowerCase().indexOf(q) !== -1;
  });
  $('companyRows').innerHTML = list.map(function (x) {
    var c = x.company, i = x.index;
    return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.address) + '</td><td>' + esc(c.shipping || '') +
      '</td><td>' + esc(c.gst) + '</td><td>' + esc(c.phone) +
      '</td><td><button type="button" data-cdel="' + i + '">Remove</button></td></tr>';
  }).join('');
  $('ccount').textContent = list.length === companies.length ? companies.length : list.length + ' of ' + companies.length;
  $('companyEmpty').style.display = list.length ? 'none' : 'block';
  $('companyEmpty').textContent = companies.length && q ? 'No companies match your search.'
    : (wb ? 'No companies yet. Choose Add company to create one.' : 'Open a file or start a new one to add companies.');
}

function afterChange() {
  refreshCompanyOptions();
  renderCompanies();
  render();
}

function confirmDiscard() {
  return !dirty || window.confirm('You have unsaved changes. Discard them?');
}

// Clears the entry fields (not the company or product choice) back to their defaults
function resetEntryFields() {
  ['ply', 'len', 'wid', 'hgt'].forEach(function (f) { $(f).value = ''; });
  resetParts();
  $('top').value = DEFAULT_TOP;
  $('qty').value = DEFAULT_QTY;
  $('productNew').value = '';
  say('');
  update();
}

// Fills the form from the last entry with this company and product
function fillFromProduct(company, product) {
  var found = null;
  for (var i = entries.length - 1; i >= 0; i--) {
    if (entries[i].company === company && entries[i].product === product) { found = entries[i]; break; }
  }
  if (!found) return;
  $('len').value = String(found.L);
  $('wid').value = String(found.W);
  $('hgt').value = String(found.H);
  $('ply').value = String(found.ply);
  setSelect('top', String(found.T));
  setParts(found);
  $('qty').value = found.Q >= 1 ? String(found.Q) : DEFAULT_QTY;
  say('Filled in the values from the last entry for ' + product + '.');
}

function fillFromEntry(e) {
  refreshCompanyOptions(e.company);
  buildProducts(e.company, e.product);
  $('ply').value = String(e.ply);
  setSelect('top', String(e.T));
  setParts(e);
  $('qty').value = e.Q >= 1 ? String(e.Q) : DEFAULT_QTY;
}

async function loadBuffer(buf, name, handle, driveId) {
  try {
    var book = XLSX.read(new Uint8Array(buf), { type: 'array' });
    var res = readEntries(book);
    var comp = readCompanies(book);
    clearUndoHistory();
    wb = book;
    entries = res.entries;
    companies = comp.companies;
    fileHandle = handle || null;
    localName = handle ? handle.name : '';
    drive.fileId = driveId || null;
    fileName = name;
    dirty = false;
    savedCopy = false;
    editIndex = null;
    setEditing(false);
    if (entries.length) fillFromEntry(entries[entries.length - 1]);
    var notes = [];
    if (res.skipped) notes.push(res.skipped + ' entry row(s) with missing values were skipped');
    if (comp.skipped) notes.push(comp.skipped + ' company row(s) missing details were skipped');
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

function newFile() {
  if (!confirmDiscard()) return;
  clearUndoHistory();
  wb = newWorkbook();
  entries = [];
  companies = [];
  fileHandle = null;
  localName = '';
  drive.fileId = null;
  fileName = 'box-reel-data.xlsx';
  dirty = false;
  savedCopy = false;
  clearForm();
  say('New workbook started. Add companies, then enter values. Choose Save to Excel or Save to Google Drive.');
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

// Writes are queued so that quick successive adds never overlap
var writeQueue = Promise.resolve();
function queueWrite(task) {
  writeQueue = writeQueue.then(task, task);
  return writeQueue;
}

function buildBlob() {
  applyEntries(wb, entries, companies);
  return new Blob([writeBytes(wb)], { type: XLSX_MIME });
}

// Writes straight into the open file. Returns 'saved', or 'no-handle' when the browser
// cannot write to a file directly and no picker is allowed. Throws on errors.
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
  if (out.drive || out.local) {
    dirty = false;
    savedCopy = false;
    clearUndoHistory();
  }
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
          savedCopy = true;
          clearUndoHistory();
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

// Used on add: saves without asking the user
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

function addEntry(ev) {
  ev.preventDefault();
  if (!wb) return;
  var v = readInputs();
  if (!v) {
    say('Choose a company and fill in every field, with QTY REG of 1 or more, NO OF PLY chosen and the LINER and FLUTE values for that ply.');
    return;
  }
  if (editIndex !== null) {
    clearUndoHistory();
    var sl = entries[editIndex].sl;
    entries[editIndex] = Object.assign({ sl: sl }, v);
    buildProducts(v.company, v.product);
    editIndex = null;
    setEditing(false);
    dirty = true;
    savedCopy = false;
    say('Updated row ' + sl + '. Choose Save to Excel to write the change to the file.');
    render();
    return;
  }
  var same = sameItemRows(v);
  var exact = same.filter(function (e) { return rowKey(e) === rowKey(v); })[0];
  if (exact) {
    say('Row ' + exact.sl + ' already has these exact values for ' + v.product + ' (' + v.company + '). Not added. Use Edit on that row to change it.');
    return;
  }
  if (same.length && !window.confirm('Row ' + same[0].sl + ' already has ' + v.product + ' for ' + v.company +
      ' with different values. Add this as another row?')) {
    say('Not added. Row ' + same[0].sl + ' already exists for this product.');
    return;
  }
  clearUndoHistory();
  v.sl = nextSl();
  entries.push(v);
  buildProducts(v.company, v.product);
  $('productNew').value = '';
  dirty = true;
  savedCopy = false;
  ['len', 'wid', 'hgt'].forEach(function (f) { $(f).value = ''; });   // company, product, ply, parts, top and qty carry over
  autoSave('Added row ' + v.sl + '.');
  $('len').focus();
}

function startEdit(i) {
  var e = entries[i];
  editIndex = i;
  refreshCompanyOptions(e.company);
  buildProducts(e.company, e.product);
  $('len').value = String(e.L);
  $('wid').value = String(e.W);
  $('hgt').value = String(e.H);
  $('ply').value = String(e.ply);
  setSelect('top', String(e.T));
  setParts(e);
  $('qty').value = String(e.Q);
  setEditing(true);
  say('Editing row ' + e.sl + '. Results update as you change values.');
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
  $('qty').value = DEFAULT_QTY;
  $('top').value = DEFAULT_TOP;
  buildProducts('', '');
  $('productNew').value = '';
  refreshCompanyOptions('');
  editIndex = null;
  setEditing(false);
  update();
}

function removeEntry(i) {
  if (i < 0 || i >= entries.length) return;
  var removed = entries.splice(i, 1)[0];
  var wasDirty = dirty;
  var wasSavedCopy = savedCopy;
  var previousEditIndex = editIndex;
  if (editIndex !== null) {
    if (editIndex === i) cancelEdit();
    else if (editIndex > i) editIndex--;
  }
  dirty = true;
  savedCopy = false;
  queueUndo({ type: 'entry', item: removed, index: i, wasDirty: wasDirty, wasSavedCopy: wasSavedCopy, editIndex: previousEditIndex }, 'Entry removed.');
  render();
}

function clearUndoHistory() {
  if (undoTimeout !== null) window.clearTimeout(undoTimeout);
  undoTimeout = null;
  undoActions = [];
  $('undoNotice').hidden = true;
}

function showUndoNotice(message) {
  $('undoText').textContent = message + (undoActions.length > 1 ? ' (' + undoActions.length + ' removals can be undone)' : '');
  $('undoNotice').hidden = false;
  if (undoTimeout !== null) window.clearTimeout(undoTimeout);
  undoTimeout = window.setTimeout(clearUndoHistory, 8000);
}

function queueUndo(action, message) {
  undoActions.push(action);
  showUndoNotice(message);
}

function undoLastRemoval() {
  var action = undoActions.pop();
  if (!action) return;
  if (action.type === 'entry') {
    entries.splice(Math.min(action.index, entries.length), 0, action.item);
    if (action.editIndex !== null && action.editIndex > action.index && editIndex !== null) editIndex++;
    dirty = action.wasDirty;
    savedCopy = action.wasSavedCopy;
    render();
    say('Entry restored.');
  } else {
    var selectedCompany = $('company').value || action.selectedCompany;
    companies.splice(Math.min(action.index, companies.length), 0, action.item);
    dirty = action.wasDirty;
    savedCopy = action.wasSavedCopy;
    refreshCompanyOptions(selectedCompany);
    renderCompanies();
    render();
  }
  if (undoActions.length) showUndoNotice('Removal undone. Undo an earlier removal?');
  else clearUndoHistory();
}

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
  // A name already used in entries (without details) can get details, but only with the same spelling
  var spelled = companyNames().filter(function (n) { return n.toLowerCase() === lower && n !== name; });
  if (spelled.length) { sayCompany('Use the existing spelling "' + spelled[0] + '" for this company.'); return; }
  clearUndoHistory();
  companies.push({ name: name, address: addr, gst: gst, phone: phone, shipping: shipping });
  companies.sort(function (a, b) { return a.name.localeCompare(b.name); });
  dirty = true;
  savedCopy = false;
  ['cname', 'caddr', 'cship', 'cgst', 'cphone'].forEach(function (f) { $(f).value = ''; });
  refreshCompanyOptions(name);
  renderCompanies();
  render();
  closeCompanyDialog();
  autoSave('Added company ' + name + ' and selected it in the entry form.');
}

function openCompanyDialog() {
  if (!wb) return;
  sayCompany('');
  var dlg = $('companyDialog');
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  $('cname').focus();
}

function closeCompanyDialog() {
  var dlg = $('companyDialog');
  if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
}

function removeCompany(i) {
  if (i < 0 || i >= companies.length) return;
  var company = companies[i];
  var name = company.name;
  var used = usageCount(name);
  if (used) { say('"' + name + '" is used by ' + used + ' entr' + (used === 1 ? 'y' : 'ies') + '. Remove those entries first.'); return; }
  var wasDirty = dirty;
  var wasSavedCopy = savedCopy;
  var selectedCompany = $('company').value;
  companies.splice(i, 1);
  dirty = true;
  savedCopy = false;
  queueUndo({ type: 'company', item: company, index: i, wasDirty: wasDirty, wasSavedCopy: wasSavedCopy, selectedCompany: selectedCompany }, 'Company removed.');
  afterChange();
}

// ---- Google Drive (works when the page is opened from a web address with keys set below) ----
var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
var DRIVE_SETUP_MSG = 'Google Drive is not set up on this copy of the page. Open the Google Drive setup guide at the bottom of the page.';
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

window.addEventListener('beforeunload', function (e) {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

$('openBtn').addEventListener('click', openFile);
$('newBtn').addEventListener('click', newFile);
$('saveBtn').addEventListener('click', saveFile);
$('driveOpenBtn').addEventListener('click', openFromDrive);
$('driveSaveBtn').addEventListener('click', saveToDrive);
window.addEventListener('online', render);
window.addEventListener('offline', render);
$('fileInput').addEventListener('change', function (e) {
  var f = e.target.files[0];
  if (f) loadFile(f, null);
  e.target.value = '';
});
$('entryForm').addEventListener('input', update);
$('entryForm').addEventListener('change', update);
$('entryForm').addEventListener('submit', addEntry);
$('clearBtn').addEventListener('click', clearForm);
$('cancelBtn').addEventListener('click', cancelEdit);
$('filter').addEventListener('input', render);
$('companyFilter').addEventListener('input', renderCompanies);
$('columnOptions').addEventListener('change', applyColumnVisibility);
$('undoBtn').addEventListener('click', undoLastRemoval);
$('undoDismiss').addEventListener('click', clearUndoHistory);
$('rows').addEventListener('click', function (e) {
  var edit = e.target.closest('button[data-edit]');
  if (edit) { startEdit(Number(edit.dataset.edit)); return; }
  var rem = e.target.closest('button[data-i]');
  if (rem) removeEntry(Number(rem.dataset.i));
});
$('companyForm').addEventListener('submit', addCompany);
$('cancelCompanyBtn').addEventListener('click', closeCompanyDialog);
document.querySelectorAll('[data-open-company]').forEach(function (b) { b.addEventListener('click', openCompanyDialog); });
$('companyRows').addEventListener('click', function (e) {
  var b = e.target.closest('button[data-cdel]');
  if (b) removeCompany(Number(b.dataset.cdel));
});
$('company').addEventListener('change', function () {
  resetEntryFields();
  buildProducts($('company').value, '');
  update();
});
$('entryTab').addEventListener('click', function () { selectTab('entry'); });
$('companyTab').addEventListener('click', function () { selectTab('company'); });
$('product').addEventListener('change', function () {
  var p = $('product').value;
  resetEntryFields();
  $('productNew').hidden = p !== '__new__';
  $('productNew').required = p === '__new__';
  if (p === '__new__') $('productNew').focus();
  else if (p) fillFromProduct($('company').value, p);
  update();
});

function selectTab(name) {
  var entrySelected = name === 'entry';
  $('entryTab').classList.toggle('active', entrySelected);
  $('entryTab').setAttribute('aria-selected', String(entrySelected));
  $('entryPanel').hidden = !entrySelected;
  $('companyTab').classList.toggle('active', !entrySelected);
  $('companyTab').setAttribute('aria-selected', String(!entrySelected));
  $('companyPanel').hidden = entrySelected;
}

buildProducts('', '');
if (window.innerWidth <= 760) {
  ['lw', 'dockle', 'cut', 'rest', 'restTotal', 'reelReg'].forEach(function (column) {
    var toggle = document.querySelector('[data-column-toggle="' + column + '"]');
    if (toggle) toggle.checked = false;
  });
}
resetParts();
$('qty').value = DEFAULT_QTY;
$('top').value = DEFAULT_TOP;
setEditing(false);
refreshCompanyOptions('');
renderCompanies();
render();
