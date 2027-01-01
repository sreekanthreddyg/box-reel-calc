// Copies the built page into deploy/index.html, the file Vercel serves as the home page.
// Run with: npm run deploy  (which builds first)
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'dist', 'box-reel-calculator.html');
const dir = path.join(root, 'deploy');
fs.mkdirSync(dir, { recursive: true });
fs.copyFileSync(src, path.join(dir, 'index.html'));
console.log('Prepared deploy/index.html from dist/box-reel-calculator.html');
