// Builds hosted/index.html: one self-contained page from public/ (UI + styles)
// with hosted/store-cloud.js as the data layer instead of the Node API.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let html = read('public/index.html');
html = html.replace('<link rel="stylesheet" href="/style.css" />', `<style>\n${read('public/style.css')}\n</style>`);
html = html.replace(
  '<script src="/store-api.js"></script>\n  <script src="/ui.js"></script>',
  `<script>\n${read('hosted/store-cloud.js')}\n</script>\n  <script>\n${read('public/ui.js')}\n</script>`
);
if (html.includes('src="/')) throw new Error('Unreplaced asset reference in hosted build');
fs.writeFileSync(path.join(root, 'hosted/index.html'), html);
console.log('Built hosted/index.html (' + html.length + ' bytes)');
