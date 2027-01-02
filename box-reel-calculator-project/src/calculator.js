// Box parameter calculator. Runs on its own page (calculator.html) and as a tab on the entry page.
// Uses the same calculations as the entry page and saves nothing.
// window.CALC_PREFIX is added to every element id ('' on calculator.html, 'bp' on the entry page).
(function () {
  var P = window.CALC_PREFIX || '';
  var PART_IDS = ['lin1', 'flu1', 'lin2', 'flu2', 'lin3', 'flu3'];
  var PART_OPTIONS = [120, 150, 180, 200, 230, 250];
  var DEFAULT_PART = '120';
  var DEFAULT_QTY = '1';

  function el(name) { return document.getElementById(P + name); }

  function fmt(x) {
    if (x === null || x === undefined || !isFinite(x)) return '–';
    return (Math.round(x * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  // A number from a box field: null when empty, NaN when invalid
  function numberField(name) {
    var s = el(name).value.trim();
    if (s === '') return null;
    var n = Number(s);
    return isFinite(n) && n >= 0 ? n : NaN;
  }

  function fillPartOptions() {
    PART_IDS.forEach(function (p) {
      el(p).innerHTML = PART_OPTIONS.map(function (v) {
        return '<option value="' + v + '"' + (String(v) === DEFAULT_PART ? ' selected' : '') + '>' + v + '</option>';
      }).join('');
    });
  }

  // The values for calc(), or null while something needed is missing
  function readBox() {
    var ply = Number(el('ply').value);
    if (PLY_OPTIONS.indexOf(ply) === -1) return null;
    var L = numberField('len'), W = numberField('wid'), H = numberField('hgt'), Q = numberField('qty');
    if ([L, W, H, Q].some(function (x) { return x === null || isNaN(x); }) || Q < 1) return null;
    var v = { L: L, W: W, H: H, T: Number(el('top').value), Q: Q, ply: ply, R: null };
    var needed = ['lin1', 'flu1'].concat(ply >= 5 ? ['lin2', 'flu2'] : [], ply === 7 ? ['lin3', 'flu3'] : []);
    PART_IDS.forEach(function (p) { v[p] = needed.indexOf(p) === -1 ? null : Number(el(p).value); });
    v.R = partsOk(v) ? restFromParts(v) : null;
    return v;
  }

  function showPlyRows() {
    var ply = Number(el('ply').value);
    el('row2').hidden = !(ply >= 5);
    el('row3').hidden = ply !== 7;
  }

  function update() {
    showPlyRows();
    var v = readBox();
    var c = v ? calc(v) : null;
    var ids = { r_lw: c && c.lw, r_dockle: c && c.dockle, r_cut: c && c.cut, r_rest: c && c.rest,
      r_restTotal: c && c.restTotal, r_gsm: c && c.gsm, r_box: c && c.box, r_reelreg: c && c.reelReg, r_reelw: c && c.reelW };
    for (var id in ids) el(id).textContent = fmt(ids[id]);
  }

  function clearBox() {
    ['len', 'wid', 'hgt', 'ply'].forEach(function (f) { el(f).value = ''; });
    PART_IDS.forEach(function (p) { el(p).value = DEFAULT_PART; });
    el('top').value = '150';
    el('qty').value = DEFAULT_QTY;
    update();
  }

  el('calcForm').addEventListener('input', update);
  el('calcForm').addEventListener('change', update);
  el('calcForm').addEventListener('submit', function (e) { e.preventDefault(); });
  if (el('clearBtn')) el('clearBtn').addEventListener('click', clearBox);

  fillPartOptions();
  PART_IDS.forEach(function (p) { el(p).value = DEFAULT_PART; });
  el('qty').value = DEFAULT_QTY;
  update();
})();
