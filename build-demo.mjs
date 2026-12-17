import * as esbuild from 'esbuild'; import fs from 'node:fs'; import path from 'node:path';
const r = await esbuild.build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', write: false, minify: true, target: 'es2020', outdir: 'x',
  plugins: [{ name: 'demo', setup(b) { b.onResolve({ filter: /\.\/db\.js$/ }, a => ({ path: path.resolve('src/db-demo.js') })); } }] });
const js = r.outputFiles.find(f => f.path.endsWith('app.js')).text;
let html = fs.readFileSync('public/index.html', 'utf8');
html = html.replace('<link rel="manifest" href="manifest.webmanifest">', '').replace(/<link rel="(icon|apple-touch-icon)"[^>]*>\n?/g, '')
  .replace('<link rel="stylesheet" href="app.css">', '<style>' + fs.readFileSync('public/app.css', 'utf8') + '\n.demo{background:#fff4e0;text-align:center;padding:6px;font-size:14px}</style>')
  .replace('<script src="config.js"></script>\n<script type="module" src="app.js"></script>', () => '<script type="module">' + js.replace(/<\/script/g, '<\\/script') + '</script>')
  .replace('<body>', '<body>\n<div class="demo"><b>DEMO</b> · try it with fake names only · data stays in this browser · "Sign out" (Settings) clears it</div>')
  .replace('<title>P&amp;O Reception</title>', '<title>P&amp;O Reception (demo)</title>\n<meta name="claude:search" content="Demo of a reception app for a prosthetics and orthotics center. Staff register people, record visits, assessments, device work, appointments and referrals, and see reports. Green and white web app with a today screen and forms.">');
fs.mkdirSync('dist-demo', { recursive: true }); fs.writeFileSync('dist-demo/index.html', html);
console.log('demo', (html.length / 1024).toFixed(0) + ' KB');
