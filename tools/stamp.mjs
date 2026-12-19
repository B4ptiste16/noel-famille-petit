// Gives every script and stylesheet an address that changes with the code, so that a page
// never runs a mix of old and new files from the browser's cache. Run before committing.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const js = readdirSync('js').filter(f => f.endsWith('.js')).sort(), sum = createHash('sha256');
for (const f of [...js.map(f => 'js/' + f), 'css/style.css']) sum.update(readFileSync(f));
const v = sum.digest('hex').slice(0, 8);
const map = `<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(js.map(f => [`./js/${f}`, `./js/${f}?v=${v}`])) })}</script>`;
for (const page of ['index.html', 'host.html', 'play.html', 'add.html']) {
  const html = readFileSync(page, 'utf8')
    .replace(/<script type="importmap">.*?<\/script>\n?/s, '')
    .replace(/href="css\/style\.css[^"]*"/, `href="css/style.css?v=${v}"`)
    .replace(/src="js\/(\w+)\.js[^"]*"/, `src="js/$1.js?v=${v}"`)
    .replace('</head>', map + '\n</head>');
  writeFileSync(page, html);
}
console.log('Stamped', v);
