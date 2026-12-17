import puppeteer from 'puppeteer-core'; import fs from 'node:fs';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); const svg = fs.readFileSync('public/icon.svg', 'utf8');
for (const s of [192, 512]) { await p.setViewport({ width: s, height: s }); await p.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body></html>`); await p.screenshot({ path: `public/icon-${s}.png`, omitBackground: true }); }
await b.close();
