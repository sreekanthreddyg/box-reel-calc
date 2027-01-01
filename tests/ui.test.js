// Tests for the page in a simulated browser (uses the built file in dist/)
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
  const fire = (id, type, v) => {
    const el = d.getElementById(id);
    if (v !== undefined) el.value = v;
    el.dispatchEvent(new w.Event(type, { bubbles: true }));
  };
  return { w, d, fire, txt: (id) => d.getElementById(id).textContent };
}

test('opens the legacy file and adds a new 3 ply entry', async () => {
  const { w, d, fire, txt } = openPage();
  await wait(200);
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'legacy-formula.xlsx'));
  await w.loadFile({ name: 'legacy-formula.xlsx', arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }, null);
  await wait(30);
  assert.equal(d.querySelectorAll('#rows tr').length, 1);

  fire('company', 'change', 'Megamarph');
  fire('product', 'change', '__new__');
  fire('productNew', 'input', 'Test box');
  fire('ply', 'change', '3');
  fire('len', 'input', '250');
  fire('wid', 'input', '180');
  fire('hgt', 'input', '90');
  fire('lin1', 'change', '120');
  fire('flu1', 'change', '120');
  d.getElementById('addBtn').click();
  await wait(100);
  assert.equal(d.querySelectorAll('#rows tr').length, 2);
  assert.match(txt('msg'), /Added row 2/);
  w.close();
});
