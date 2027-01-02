// Copies the built pages into deploy/: index.html (entry page) and calculator.html (calculator).
// Run with: npm run deploy  (which builds first)
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'deploy');
fs.mkdirSync(dir, { recursive: true });
// Give the deployed pages their short names, and point the links at those names
function copyPage(from, to) {
  const html = fs.readFileSync(path.join(root, 'dist', from), 'utf8')
    .replace(/box-reel-calculator-parameters\.html/g, 'calculator.html')
    .replace(/box-reel-calculator\.html/g, 'index.html');
  fs.writeFileSync(path.join(dir, to), html, 'utf8');
}
copyPage('box-reel-calculator.html', 'index.html');
copyPage('box-reel-calculator-parameters.html', 'calculator.html');
console.log('Prepared deploy/index.html and deploy/calculator.html');
