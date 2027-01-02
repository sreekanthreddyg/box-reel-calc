// Tests for the box parameter calculator page (uses the built file in dist/)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'dist', 'box-reel-calculator-parameters.html'), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('calculates the sample box with default liner and flute values', async () => {
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'file:///calc.html' });
  const d = dom.window.document;
  const fire = (id, type, v) => {
    const el = d.getElementById(id);
    if (v !== undefined) el.value = v;
    el.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
  };
  await wait(100);
  assert.equal(d.getElementById('r_box').textContent, '–');
  fire('len', 'input', '390');
  fire('wid', 'input', '305');
  fire('hgt', 'input', '260');
  fire('ply', 'change', '5');
  fire('qty', 'input', '1000');
  assert.equal(d.getElementById('r_rest').textContent, '576');
  assert.equal(d.getElementById('r_restTotal').textContent, '726');
  assert.equal(d.getElementById('r_box').textContent, '620');
  assert.equal(d.getElementById('r_reelw').textContent, '620');
  dom.window.close();
});
