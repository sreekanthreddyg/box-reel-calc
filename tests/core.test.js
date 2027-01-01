// Tests for the calculations and the Excel reading and writing (src/core.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const XLSX = require('../vendor/xlsx.full.min.js');
const ctx = { XLSX, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'core.js'), 'utf8'), ctx);

const base = { company: 'Test', product: 'P', L: 390, W: 305, H: 260, T: 150, Q: 1000 };

test('REST for 3, 5 and 7 ply', () => {
  const p3 = Object.assign({ ply: 3, lin1: 10, flu1: 20 }, base);
  const p5 = Object.assign({ ply: 5, lin1: 10, flu1: 20, lin2: 12, flu2: 18 }, base);
  const p7 = Object.assign({ ply: 7, lin1: 10, flu1: 20, lin2: 12, flu2: 18, lin3: 8, flu3: 15 }, base);
  assert.equal(ctx.calc(p3).rest, 38);
  assert.equal(ctx.calc(p5).rest, 75.2);
  assert.equal(ctx.calc(p7).rest, 104.2);
});

test('example box: 5 ply, L+W over 198 gives TOTAL GSM 1452 and BOX WEIGHT 2450', () => {
  const row = { company: 'X', product: 'P', L: 635, W: 630, H: 630, T: 150, Q: 100, ply: 5,
    lin1: 120, flu1: 120, lin2: 120, flu2: 120 };
  const c = ctx.calc(row);
  assert.equal(c.rest, 576);
  assert.equal(c.gsm, 1452);
  assert.equal(c.box, 2450);
});

test('entries survive a save and reload', () => {
  const entries = [
    Object.assign({ sl: 1, ply: 3, lin1: 10, flu1: 20 }, base),
    Object.assign({ sl: 2, ply: 5, lin1: 10, flu1: 20, lin2: 12, flu2: 18 }, base, { Q: 500 }),
  ];
  const bytes = Buffer.from(ctx.writeBytes(ctx.applyEntries(ctx.newWorkbook(), entries, [])));
  const back = ctx.readEntries(XLSX.read(bytes, { type: 'buffer' }));
  assert.equal(back.entries.length, 2);
  assert.equal(back.entries.map((e) => e.ply).join(','), '3,5');
  assert.equal(back.entries[1].R, 75.2);
});

test('an older file without liner columns keeps its saved REST', () => {
  const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'legacy-formula.xlsx'));
  const res = ctx.readEntries(XLSX.read(buf, { type: 'buffer' }));
  assert.equal(res.entries.length, 1);
  assert.equal(res.entries[0].R, 120);
  assert.equal(res.entries[0].ply, 5);
});

test('a file with missing columns is refused', () => {
  const bad = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(bad, XLSX.utils.aoa_to_sheet([['SLNO', 'COMPANY']]), 'Sheet1');
  assert.throws(() => ctx.readEntries(bad), /missing the column/);
});
