// Builds dist/box-reel-calculator.html: one file with the styles, Excel library and scripts inside.
// Run with: npm run build
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

let html = read('index.html');

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) => {
  const css = read(href);
  if (/<\/style/i.test(css)) throw new Error(href + ' contains </style');
  return '<style>\n' + css + '</style>';
});

html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
  const js = read(src);
  if (/<\/script/i.test(js)) throw new Error(src + ' contains </script');
  return '<script>\n' + js + '\n</script>';
});

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'box-reel-calculator.html'), html, 'utf8');
console.log('Built dist/box-reel-calculator.html (' + Buffer.byteLength(html) + ' bytes)');
