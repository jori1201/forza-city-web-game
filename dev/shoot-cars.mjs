import { createRequire } from 'module';
import { execSync } from 'child_process';
const { chromium } = createRequire(import.meta.url)(execSync('npm root -g').toString().trim() + '/playwright');
const [out, cars, views, extra = ''] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const vs = views.split(','), [w, h] = [900, 520];
for (const c of cars.split(',')) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text()) && console.log(c, m.text().slice(0, 1500)));
  p.on('pageerror', (e) => console.log(c, 'PAGEERR', e.message, e.stack?.slice(0, 600)));
  await p.goto(`http://localhost:5173/dev/cars.html?car=${c}${extra}`);
  await p.waitForFunction('window.ready', null, { timeout: 90000 });
  for (const v of vs) { await p.evaluate((x) => window.shot(x), v); await p.screenshot({ path: `${out}/${c}-${v}.png` }); }
  await p.close();
}
await b.close();
