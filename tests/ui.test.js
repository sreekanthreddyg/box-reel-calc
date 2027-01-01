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
  assert.equal(d.getElementById('slno'), null);
  assert.equal(d.querySelector('#entryPanel thead').textContent.includes('SLNO'), false);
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
  assert.ok(Array.from(d.getElementById('product').options).some((option) => option.value === 'Test box'));
  d.getElementById('companyTab').click();
  assert.equal(d.getElementById('companyPanel').hidden, false);
  assert.equal(d.getElementById('companyTab').getAttribute('aria-selected'), 'true');
  d.querySelector('[data-open-company]').click();
  for (const [id, value] of Object.entries({
    cname: 'New customer',
    caddr: '1 Test Road',
    cgst: '123456789012345',
    cphone: '1234567890',
  })) d.getElementById(id).value = value;
  d.getElementById('companyForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await wait(30);
  assert.equal(d.getElementById('company').value, 'New customer');
  assert.equal(Array.from(d.getElementById('product').options).some((option) => option.value === 'Test box'), false);
  fire('company', 'change', 'Megamarph');
  assert.ok(Array.from(d.getElementById('product').options).some((option) => option.value === 'Test box'));
  d.getElementById('entryTab').click();
  assert.equal(d.getElementById('entryPanel').hidden, false);
  w.close();
});

test('walkthrough guides through company setup and entry creation', () => {
  const { w, d } = openPage();
  assert.equal(d.querySelector('summary'), null);
  d.getElementById('walkthroughBtn').click();
  assert.equal(d.getElementById('walkthroughTitle').textContent, 'Start with a workbook');
  assert.equal(d.querySelectorAll('.walkthrough-target').length, 2);

  d.getElementById('walkthroughNext').click();
  assert.equal(d.getElementById('walkthroughTitle').textContent, 'Add your company');
  assert.equal(d.getElementById('companyPanel').hidden, false);

  d.getElementById('walkthroughNext').click();
  assert.equal(d.getElementById('walkthroughTitle').textContent, 'Choose a company and product');
  assert.equal(d.getElementById('entryPanel').hidden, false);

  d.getElementById('walkthroughNext').click();
  d.getElementById('walkthroughNext').click();
  assert.equal(d.getElementById('walkthroughNext').textContent, 'Finish');
  d.getElementById('walkthroughNext').click();
  assert.equal(d.getElementById('walkthroughDialog').hasAttribute('open'), false);
  assert.equal(d.querySelectorAll('.walkthrough-target').length, 0);
  w.close();
});
