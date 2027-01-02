// Builds one-file versions of the pages into dist/. Run with: npm run build
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const pages = [
  { src: 'index.html', out: 'box-reel-calculator.html' },                 // entry page (saves to Excel and Drive)
  { src: 'calculator.html', out: 'box-reel-calculator-parameters.html' }, // calculator only (saves nothing)
];

// Links between the pages must point at the file names used in dist/
const pageLinks = {
  'index.html': 'box-reel-calculator.html',
  'calculator.html': 'box-reel-calculator-parameters.html',
};

function inline(html) {
  html = html.replace(/href="(index|calculator)\.html"/g, (m, name) => 'href="' + pageLinks[name + '.html'] + '"');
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
  return html;
}

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
for (const page of pages) {
  const html = inline(read(page.src));
  fs.writeFileSync(path.join(root, 'dist', page.out), html, 'utf8');
  console.log('Built dist/' + page.out + ' (' + Buffer.byteLength(html) + ' bytes)');
}
