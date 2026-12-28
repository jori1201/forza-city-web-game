// Headless driver: node dev/play.mjs outDir script.js   (script gets {page, shot})
import { createRequire } from 'module'; import { execSync } from 'child_process'; import { pathToFileURL } from 'url'; import { resolve } from 'path';
const { chromium } = createRequire(import.meta.url)(execSync('npm root -g').toString().trim() + '/playwright');
const [out, script, query = 'q=medium', base = 'http://localhost:5173/'] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1280, height: 720 } }); let errs = 0;
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver|GroupMarker/.test(m.text()) && errs++ < 6) console.log('[console]', m.text().slice(0, 1800)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message, e.stack?.slice(0, 500))); page.on('requestfailed', (e) => console.log('[failed]', e.url()));
const t = Date.now(); await page.goto(`${base}?${query.includes("live") ? "" : "shot&"}${query}`);
await page.waitForFunction('window.__ready || /could not/.test(document.getElementById("loadmsg")?.textContent)', null, { timeout: 240000 });
console.log('ready', ((Date.now() - t) / 1000).toFixed(1) + 's', await page.evaluate(() => (window.__ready ? 'ok' : document.getElementById('loadmsg').textContent))); await page.waitForTimeout(800);
const shot = (n) => page.screenshot({ path: `${out}/${n}.png`, timeout: 120000 });
try { await (await import(pathToFileURL(resolve(script)))).default({ page, shot }); } finally { await b.close(); }
