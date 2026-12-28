import { createRequire } from 'module'; import { execSync } from 'child_process';
const { chromium } = createRequire(import.meta.url)(execSync('npm root -g').toString().trim() + '/playwright');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 900, height: 520 } });
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('requestfailed', (e) => console.log('FAIL', e.url()));
await p.goto('http://localhost:5173/dev/glb.html'); await p.waitForFunction('window.ready', null, { timeout: 90000 });
for (const v of ['front34', 'rear34', 'side', 'top']) { await p.evaluate((x) => shot(x), v); await p.screenshot({ path: `${process.argv[2]}/glb-${v}.png` }); }
console.log(await p.evaluate(() => [size, tris, calls])); await b.close();
