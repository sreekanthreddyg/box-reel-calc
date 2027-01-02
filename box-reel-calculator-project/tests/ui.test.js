// Tests for the entry page in a simulated browser (uses the built file in dist/)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'dist', 'box-reel-calculator.html'), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function openPage() {
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'file:///box.html' });
  const w = dom.window;
  const d = w.document;
  w.confirm = () => true;
  const fire = (id, type, v) => {
    const el = d.getElementById(id);
    if (v !== undefined) el.value = v;
    el.dispatchEvent(new w.Event(type, { bubbles: true }));
  };
  return { w, d, fire, txt: (id) => d.getElementById(id).textContent };
}

test('opens the legacy file, lists its product, and fills in the company from it', async () => {
  const { w, d, fire } = openPage();
  await wait(200);
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'legacy-formula.xlsx'));
  await w.loadFile({ name: 'legacy-formula.xlsx', arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }, null);
  await wait(30);
  assert.equal(d.querySelectorAll('#rows tr').length, 1);
  assert.equal(d.querySelector('#product option[value="0"]').textContent, 'SWIFF TC 500 ML (Megamarph)');
  fire('product', 'change', '0');
  assert.equal(d.getElementById('company').value, 'Megamarph');
  w.close();
});

test('adds a 3 ply entry for a product and shows the SL NO column is gone', async () => {
  const { w, d, fire, txt } = openPage();
  await wait(200);
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'legacy-formula.xlsx'));
  await w.loadFile({ name: 'legacy-formula.xlsx', arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }, null);
  await wait(30);
  const headers = [...d.querySelectorAll('thead th')].map((t) => t.textContent);
  assert.equal(headers.includes('SLNO'), false);
  fire('product', 'change', '0');
  fire('ply', 'change', '3');
  fire('len', 'input', '250');
  fire('wid', 'input', '180');
  fire('hgt', 'input', '90');
  d.getElementById('addBtn').click();
  await wait(100);
  assert.equal(d.querySelectorAll('#rows tr').length, 2);
  assert.match(txt('msg'), /Added the entry/);
  w.close();
});

test('the Box parameters tab calculates the sample box and saves nothing', async () => {
  const { w, d, fire, txt } = openPage();
  await wait(200);
  d.querySelector('[data-tab="calc"]').click();
  assert.equal(d.getElementById('tabCalc').hidden, false);
  assert.equal(d.getElementById('tabEntry').hidden, true);
  fire('bplen', 'input', '390');
  fire('bpwid', 'input', '305');
  fire('bphgt', 'input', '260');
  fire('bpply', 'change', '5');
  fire('bpqty', 'input', '1000');
  assert.equal(txt('bpr_rest'), '576');
  assert.equal(txt('bpr_restTotal'), '726');
  assert.equal(txt('bpr_box'), '620');
  assert.equal(txt('bpr_reelw'), '620');
  assert.equal(d.getElementById('rows').children.length, 0);
  w.close();
});
