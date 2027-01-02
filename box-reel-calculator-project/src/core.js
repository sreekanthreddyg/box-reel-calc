// ---- Box and Reel core ----
// Columns: A SLNO ... J NO OF PLY, K TOP, L-Q LINER/FLUTE 1-3, R REST (formula), S TOTAL REST, ...
var HEADERS = ['SLNO', 'COMPANY', 'PRODUCT', 'LENGTH', 'WIDTH', 'HEIGHT', 'L+W', 'DOCKLE', 'CUTTING SIZE',
  'NO OF PLY', 'TOP', 'LINER1', 'FLUTE1', 'LINER2', 'FLUTE2', 'LINER3', 'FLUTE3',
  'REST', 'TOTAL REST', 'TOTAL GSM', 'BOX WEIGHT', 'RELL REG', 'REEL WEIGHT', 'QTY REG'];
var COLS = 'ABCDEFGHIJKLMNOPQRSTUVWX'.split('');
var C = { SLNO: 'A', COMPANY: 'B', PRODUCT: 'C', LENGTH: 'D', WIDTH: 'E', HEIGHT: 'F', LW: 'G', DOCKLE: 'H',
  CUT: 'I', PLY: 'J', TOP: 'K', LIN1: 'L', FLU1: 'M', LIN2: 'N', FLU2: 'O', LIN3: 'P', FLU3: 'Q',
  REST: 'R', TREST: 'S', GSM: 'T', BOX: 'U', RELL: 'V', REEL: 'W', QTY: 'X' };
var PLY_OPTIONS = [3, 5, 7];
var SHEET_NAME = 'Sheet1';

function roundUp(x) { return Math.ceil(x - 1e-9); }
function roundTens(x) { var s = x < 0 ? -1 : 1; return s * Math.round(Math.abs(x) / 10 + 1e-9) * 10; }

// True when the liner and flute values needed for this ply are all present
function partsOk(v) {
  if (v.lin1 == null || v.flu1 == null) return false;
  if (v.ply >= 5 && (v.lin2 == null || v.flu2 == null)) return false;
  if (v.ply === 7 && (v.lin3 == null || v.flu3 == null)) return false;
  return true;
}

// REST = FLUTE1*1.4 + LINER1 (+ FLUTE2*1.4 + LINER2) (+ FLUTE3*1.4 + LINER3)
function restFromParts(v) {
  var r = v.flu1 * 1.4 + v.lin1;
  if (v.ply >= 5) r = r + v.flu2 * 1.4 + v.lin2;
  if (v.ply === 7) r = r + v.flu3 * 1.4 + v.lin3;
  return r;
}

// Values for one entry. Rows saved before the liner and flute columns existed keep their REST value.
function calc(v) {
  var L = v.L, W = v.W, H = v.H, T = v.T, Q = v.Q;
  var R = partsOk(v) ? restFromParts(v) : v.R;
  var lw = roundUp(((L + W) * 2 + 50) / 10);                               // L+W
  var dockle = roundTens(W + H + 20) / 10;                                 // DOCKLE
  var cut = roundUp(lw > 198 ? (L + W + 50) / 10 : lw);                    // CUTTING SIZE
  var restTotal = T + R;                                                   // TOTAL REST = TOP + REST
  var gsm = roundUp(lw > 198 ? restTotal * 2 : restTotal);                 // TOTAL GSM
  var box = roundTens(dockle * cut * gsm / 10000);                         // BOX WEIGHT
  var reelReg = roundUp(dockle > 75 ? dockle : dockle * 2);                // RELL REG
  var reelW = box * Q / 1000;                                              // REEL WEIGHT
  return { lw: lw, dockle: dockle, cut: cut, rest: R, restTotal: restTotal, gsm: gsm,
    box: box, reelReg: reelReg, reelW: reelW };
}

// The workbook formulas for row r, written from the column letters above
function rowFormulas(r) {
  function a(k) { return C[k] + r; }
  var rest = 'IF(' + a('PLY') + '=3,((' + a('FLU1') + '*1.4)+' + a('LIN1') + '),' +
    'IF(' + a('PLY') + '=5,((' + a('FLU1') + '*1.4)+' + a('LIN1') + '+(' + a('FLU2') + '*1.4)+' + a('LIN2') + '),' +
    'IF(' + a('PLY') + '=7,((' + a('FLU1') + '*1.4)+' + a('LIN1') + '+(' + a('FLU2') + '*1.4)+' + a('LIN2') +
    '+(' + a('FLU3') + '*1.4)+' + a('LIN3') + '),NA())))';
  var trest = '(' + a('TOP') + '+' + a('REST') + ')';   // TOTAL REST = TOP + REST
  return {
    LW: 'ROUNDUP((((' + a('LENGTH') + '+' + a('WIDTH') + ')*2)+50)/10,0)',
    DOCKLE: '(ROUND((' + a('WIDTH') + '+' + a('HEIGHT') + '+20),-1))/10',
    CUT: 'ROUNDUP(IF(' + a('LW') + '>198,((' + a('LENGTH') + '+' + a('WIDTH') + '+50)/10), ((' + a('LW') + '))),0)',
    REST: rest,
    TREST: trest,
    GSM: 'ROUNDUP(IF(' + a('LW') + '>198,(' + a('TREST') + '*2),(' + a('TREST') + ')),0)',
    BOX: 'ROUND(((' + a('DOCKLE') + '*' + a('CUT') + ')*' + a('GSM') + ')/10000,-1)',
    RELL: 'ROUNDUP(IF(' + a('DOCKLE') + '>75,((' + a('DOCKLE') + ')), ((' + a('DOCKLE') + '*2))),0)',
    REEL: '(' + a('BOX') + '*' + a('QTY') + ')/1000'
  };
}

// One Excel row: inputs as values, calculated columns as formulas with the computed value stored too
function rowCells(e, r) {
  var c = calc(e), f = rowFormulas(r), parts = partsOk(e);
  var cells = {};
  function put(key, cell) { if (cell) cells[C[key]] = cell; }
  function n(x) { return x == null ? null : { t: 'n', v: x }; }
  put('SLNO', { t: 'n', v: e.sl });
  put('COMPANY', { t: 's', v: e.company });
  put('PRODUCT', { t: 's', v: e.product });
  put('LENGTH', n(e.L));
  put('WIDTH', n(e.W));
  put('HEIGHT', n(e.H));
  put('LW', { t: 'n', v: c.lw, f: f.LW });
  put('DOCKLE', { t: 'n', v: c.dockle, f: f.DOCKLE });
  put('CUT', { t: 'n', v: c.cut, f: f.CUT });
  put('PLY', n(e.ply));
  put('TOP', n(e.T));
  put('LIN1', n(e.lin1));
  put('FLU1', n(e.flu1));
  put('LIN2', n(e.lin2));
  put('FLU2', n(e.flu2));
  put('LIN3', n(e.lin3));
  put('FLU3', n(e.flu3));
  put('REST', parts ? { t: 'n', v: c.rest, f: f.REST } : n(c.rest));
  put('TREST', { t: 'n', v: c.restTotal, f: f.TREST });
  put('GSM', { t: 'n', v: c.gsm, f: f.GSM });
  put('BOX', { t: 'n', v: c.box, f: f.BOX });
  put('RELL', { t: 'n', v: c.reelReg, f: f.RELL });
  put('QTY', n(e.Q));
  put('REEL', { t: 'n', v: c.reelW, f: f.REEL });
  return cells;
}

function buildSheet(entries) {
  var ws = {};
  HEADERS.forEach(function (h, i) { ws[COLS[i] + '1'] = { t: 's', v: h }; });
  entries.forEach(function (e, i) {
    var r = i + 2;
    var cells = rowCells(e, r);
    for (var col in cells) ws[col + r] = cells[col];
  });
  ws['!ref'] = 'A1:X' + (entries.length + 1);
  ws['!cols'] = [9, 14, 20, 9, 9, 9, 8, 9, 12, 10, 8, 9, 9, 9, 9, 9, 9, 9, 12, 10, 12, 10, 9, 13].map(function (w) { return { wch: w }; });
  return ws;
}

function newWorkbook() {
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildSheet([]), SHEET_NAME);
  return wb;
}

function cellText(cell) { return cell && cell.v != null ? String(cell.v).trim() : ''; }

function cellNum(cell) {
  if (!cell) return null;
  var v = cell.v;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))) return Number(v);
  return null;
}

// Reads the entries from the first sheet, matching columns by their header names.
// Throws if a required column is missing.
function readEntries(wb) {
  var ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws || !ws['!ref']) throw new Error('This workbook has no data sheet.');
  var range = XLSX.utils.decode_range(ws['!ref']);
  var col = {};
  for (var ci = range.s.c; ci <= range.e.c; ci++) {
    var letter = XLSX.utils.encode_col(ci);
    var h = cellText(ws[letter + '1']).toUpperCase();
    if (h && !col[h]) col[h] = letter;
  }
  var required = ['SLNO', 'COMPANY', 'PRODUCT', 'LENGTH', 'WIDTH', 'HEIGHT', 'TOP', 'QTY REG'];
  var missing = required.filter(function (h) { return !col[h]; });
  if (missing.length) throw new Error('Row 1 is missing the column(s): ' + missing.join(', ') + '.');

  function cellAt(h, r) { return col[h] ? ws[col[h] + r] : undefined; }
  function num(h, r) { return cellNum(cellAt(h, r)); }
  function txt(h, r) { return cellText(cellAt(h, r)); }
  var known = required.concat(['NO OF PLY', 'LINER1', 'FLUTE1', 'LINER2', 'FLUTE2', 'LINER3', 'FLUTE3', 'REST']);

  var entries = [], skipped = 0;
  for (var r = 2; r <= range.e.r + 1; r++) {
    var blank = known.every(function (h) { return txt(h, r) === ''; });
    if (blank) continue;
    var ply = col['NO OF PLY'] ? num('NO OF PLY', r) : 5;   // files without the column were all 5 ply
    var e = {
      sl: num('SLNO', r), company: txt('COMPANY', r), product: txt('PRODUCT', r),
      L: num('LENGTH', r), W: num('WIDTH', r), H: num('HEIGHT', r), T: num('TOP', r),
      Q: num('QTY REG', r), ply: ply,
      lin1: num('LINER1', r), flu1: num('FLUTE1', r),
      lin2: num('LINER2', r), flu2: num('FLUTE2', r),
      lin3: num('LINER3', r), flu3: num('FLUTE3', r),
      R: num('REST', r)
    };
    var bad = [e.L, e.W, e.H, e.T, e.Q, e.ply].some(function (x) { return x === null || x < 0; })
      || PLY_OPTIONS.indexOf(e.ply) === -1;
    if (!bad) {
      if (partsOk(e)) e.R = restFromParts(e);
      else if (e.R === null || e.R < 0) bad = true;
    }
    if (bad) { skipped++; continue; }
    if (e.sl === null) e.sl = entries.length + 1;
    entries.push(e);
  }
  return { entries: entries, skipped: skipped };
}

// ---- Company master: a second sheet named Companies ----
var COMPANY_SHEET = 'Companies';
var COMPANY_HEADERS = ['COMPANY NAME', 'ADDRESS', 'GST NO', 'PHONE NO', 'SHIPPING ADDRESS'];

function buildCompanySheet(companies) {
  var ws = {};
  COMPANY_HEADERS.forEach(function (h, i) { ws['ABCDE'[i] + '1'] = { t: 's', v: h }; });
  companies.forEach(function (c, i) {
    var r = i + 2;
    ws['A' + r] = { t: 's', v: c.name };
    ws['B' + r] = { t: 's', v: c.address };
    ws['C' + r] = { t: 's', v: c.gst };
    ws['D' + r] = { t: 's', v: c.phone };
    ws['E' + r] = { t: 's', v: c.shipping || '' };
  });
  ws['!ref'] = 'A1:E' + (companies.length + 1);
  ws['!cols'] = [{ wch: 26 }, { wch: 40 }, { wch: 18 }, { wch: 14 }, { wch: 40 }];
  return ws;
}

// Reads the Companies sheet. Rows missing any of the four mandatory fields are skipped.
function readCompanies(wb) {
  var ws = wb.Sheets[COMPANY_SHEET];
  var out = [], skipped = 0;
  if (!ws || !ws['!ref']) return { companies: out, skipped: 0 };
  var range = XLSX.utils.decode_range(ws['!ref']);
  for (var r = 2; r <= range.e.r + 1; r++) {
    var name = cellText(ws['A' + r]), addr = cellText(ws['B' + r]);
    var gst = cellText(ws['C' + r]), phone = cellText(ws['D' + r]);
    if (!name && !addr && !gst && !phone) continue;
    if (!name || !addr || !gst || !phone) { skipped++; continue; }
    out.push({ name: name, address: addr, gst: gst, phone: phone, shipping: cellText(ws['E' + r]) });
  }
  return { companies: out, skipped: skipped };
}

function applyCompanies(wb, companies) {
  wb.Sheets[COMPANY_SHEET] = buildCompanySheet(companies);
  if (wb.SheetNames.indexOf(COMPANY_SHEET) === -1) wb.SheetNames.push(COMPANY_SHEET);
  return wb;
}

// Replaces the first sheet with the given entries and writes the Companies sheet.
// Other sheets in the workbook are kept.
function applyEntries(wb, entries, companies, products) {
  var name = wb.SheetNames.length ? wb.SheetNames[0] : SHEET_NAME;
  if (!wb.SheetNames.length) wb.SheetNames.push(name);
  wb.Sheets[name] = buildSheet(entries);
  applyCompanies(wb, companies || readCompanies(wb).companies);
  applyProducts(wb, products || readProducts(wb).products);
  return wb;
}

// ---- Product master: a third sheet named Products (each product belongs to one company) ----
var PRODUCTS_SHEET = 'Products';
var PRODUCT_HEADERS = ['PRODUCT NAME', 'COMPANY NAME'];

function buildProductSheet(products) {
  var ws = {};
  PRODUCT_HEADERS.forEach(function (h, i) { ws['AB'[i] + '1'] = { t: 's', v: h }; });
  products.forEach(function (p, i) {
    var r = i + 2;
    ws['A' + r] = { t: 's', v: p.name };
    ws['B' + r] = { t: 's', v: p.company };
  });
  ws['!ref'] = 'A1:B' + (products.length + 1);
  ws['!cols'] = [{ wch: 28 }, { wch: 28 }];
  return ws;
}

function readProducts(wb) {
  var ws = wb.Sheets[PRODUCTS_SHEET];
  var out = [], skipped = 0;
  if (!ws || !ws['!ref']) return { products: out, skipped: 0 };
  var range = XLSX.utils.decode_range(ws['!ref']);
  for (var r = 2; r <= range.e.r + 1; r++) {
    var name = cellText(ws['A' + r]), company = cellText(ws['B' + r]);
    if (!name && !company) continue;
    if (!name || !company) { skipped++; continue; }
    out.push({ name: name, company: company });
  }
  return { products: out, skipped: skipped };
}

function applyProducts(wb, products) {
  wb.Sheets[PRODUCTS_SHEET] = buildProductSheet(products);
  if (wb.SheetNames.indexOf(PRODUCTS_SHEET) === -1) wb.SheetNames.push(PRODUCTS_SHEET);
  return wb;
}

function writeBytes(wb) {
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
}
