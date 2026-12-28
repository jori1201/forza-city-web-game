// Real keyboard events through the real loop: PART unused, run with "q=low&live"
export default async ({ page, shot }) => {
  const st = () => page.evaluate(() => { const f = __fc, q = f.v.body.rotation(); return { kmh: +(f.v.speed * 3.6).toFixed(1), gear: f.v.gear, cam: f.S.cam, lights: f.S.lights, mode: f.S.mode, yaw: +Math.atan2(2 * (q.w * q.y), 1 - 2 * q.y * q.y).toFixed(2), t: +f.S.t.toFixed(1) }; });
  const until = async (k, n) => { const t0 = (await st()).t; await page.keyboard.down(k); await page.waitForFunction((t) => __fc.S.t > t, t0 + n, { timeout: 40000 }); await page.keyboard.up(k); console.log(k, JSON.stringify(await st())); };
  await page.click('#play'); console.log('play', JSON.stringify(await st()));
  await until('KeyW', 2.5); await until('KeyA', 0.4); await until('KeyD', 0.4); await until('KeyS', 4);
  for (const k of ['KeyC', 'KeyL', 'KeyR', 'Escape']) { await page.keyboard.press(k); await page.waitForTimeout(400); console.log(k, JSON.stringify(await st())); }
  await page.evaluate(() => { const w = document.getElementById('weather'); w.value = 'rain'; w.dispatchEvent(new Event('change')); }); await page.evaluate(() => document.getElementById('play').click()); await page.waitForTimeout(400); console.log('resume', JSON.stringify(await st()), await page.evaluate(() => __fc.S.weather));
};
