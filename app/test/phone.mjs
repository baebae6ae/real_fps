// Installs the app on the virtual phone and plays with it: the start, the camera question, a room on the real server, sharing, a round, back.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDP = createRequire(import.meta.url)('chrome-remote-interface'), PKG = 'io.github.baebae6ae.hexastrike', apk = process.argv[2];
const sh = c => execSync(c, { maxBuffer: 1e8, timeout: 60000 }), adb = c => { try { return sh(`adb shell "${c}"`).toString(); } catch (e) { return ''; } }, sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync('out', { recursive: true }); const res = [], errs = []; let no = 0;
const shot = n => { try { fs.writeFileSync(`out/${String(++no).padStart(2, '0')}-${n}.png`, sh('adb exec-out screencap -p')); } catch (e) { /* goes on */ } };
const finish = async () => { await sheet().catch(e => console.log(e.message)); try { fs.writeFileSync('out/logcat.txt', sh('adb logcat -d')); } catch (e) { /* none */ } const bad = res.filter(r => !r[0]); console.log(`::notice title=phone::${res.map(r => `${r[0] ? 'ok' : 'BAD'} ${r[1]}${r[2] ? ` (${r[2]})` : ''}`).concat(errs.slice(0, 8).map(e => 'ERROR ' + e)).join('%0A').replace(/\n/g, ' ').slice(0, 6000)}`); process.exit(bad.length || errs.length ? 1 : 0); };
setTimeout(() => { res.push([false, "took too long"]); finish(); }, 12 * 60000).unref();
// with PICS set, small pictures of every step travel in the run's notes (for machines that cannot fetch the full ones)
const sheet = async () => { if (!process.env.PICS) return; const sharp = createRequire(import.meta.url)('sharp'), f = fs.readdirSync('out').filter(n => n.endsWith('.png')), W = 216, H = 480, N = 8;
  for (let k = 0; k < f.length; k += N) { const g = await Promise.all(f.slice(k, k + N).map(async (n, i) => ({ input: await sharp('out/' + n).resize(W, H, { fit: 'inside' }).toBuffer(), left: i * W, top: 0 }))); let q = 50, b; do { b = await sharp({ create: { width: W * N, height: H, channels: 3, background: '#000' } }).composite(g).webp({ quality: q }).toBuffer(); q -= 8; } while (b.length > 46000 && q > 5); console.log(`::notice title=pics${k / N}::${b.toString('base64')}`); } };
const step = async (n, f) => { try { res.push([true, n, await f() || '']); } catch (e) { res.push([false, n, String(e.message || e).split('\n')[0].slice(0, 300)]); } console.log(res.at(-1)); shot(n.replace(/\W+/g, '-')); };

sh(`adb install -r ${apk}`); if (!process.env.FIRST) adb('settings put secure immersive_mode_confirmations confirmed');   // Android's own "viewing full screen" note, shown once per phone adb('logcat -c'); adb(`am start -W -n ${PKG}/.MainActivity`); await sleep(5000); shot('launch');
let c; for (let i = 0; i < 20 && !c; i++) try {
  const pid = adb(`pidof ${PKG}`).trim(); sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
  const t = (await CDP.List({ port: 9222 })).find(x => x.type === 'page'); c = await CDP({ port: 9222, target: t.webSocketDebuggerUrl, local: true });
} catch (e) { await sleep(3000); }
if (!c) { res.push([false, "the app is not running"]); await finish(); }
const { Runtime } = c; await Runtime.enable(); Runtime.exceptionThrown(e => errs.push((e.exceptionDetails.exception?.description || e.exceptionDetails.text).slice(0, 300)));
Runtime.consoleAPICalled(e => { if (e.type === 'error') { const t = e.args.map(a => a.value ?? a.description).join(' '); if (!/XNNPACK/.test(t)) errs.push(t.slice(0, 300)); } });
const ev = async x => { const r = await Promise.race([Runtime.evaluate({ expression: x, awaitPromise: true, returnByValue: true, userGesture: true }), sleep(40000).then(() => { throw new Error('no answer: ' + x.slice(0, 80)); })]); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const until = async (x, s, what) => { for (const t = Date.now(); Date.now() - t < s * 1000; await sleep(500)) if (await ev(x)) return; throw new Error('never: ' + (what || x)); };
const click = q => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e) throw new Error('missing ' + ${JSON.stringify(q)}); e.click(); })()`), open = q => `(() => { const e = document.querySelector('${q}'); return !!e && !e.classList.contains('hidden') && e.getBoundingClientRect().width > 0; })()`;
const focus = () => (adb('dumpsys window').match(/mCurrentFocus=(.*)/) || [])[1] || '', back = async () => { adb('input keyevent 4'); await sleep(1500); };
// answers the system's own question by tapping the button with this text
const tap = async re => { for (let i = 0; i < 8; i++) { adb('uiautomator dump /sdcard/u.xml'); const m = [...adb('cat /sdcard/u.xml').matchAll(/text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].find(m => re.test(m[1])); if (m) { adb(`input tap ${(+m[2] + +m[4]) / 2 | 0} ${(+m[3] + +m[5]) / 2 | 0}`); return m[1]; } await sleep(1500); } throw new Error('no such question on the screen; in front: ' + focus() + ' ' + adb('uiautomator dump /sdcard/u.xml').slice(0, 80)); };

await step('starts', async () => { await until(`!document.getElementById('load')`, 120, 'the loading picture goes away'); return ev(`navigator.userAgent.match(/Chrome\\/[\\d.]+/)[0] + ' ' + innerWidth + 'x' + innerHeight + ' ' + location.origin`); });
await step('knows it is the app, own typefaces', async () => { const r = await ev(`(async () => { await document.fonts.load('20px "Black Han Sans"', '불'); return [document.documentElement.classList.contains('app'), document.fonts.check('20px "Black Han Sans"', '불'), [...document.fonts].filter(f => f.status === 'loaded').length].join(); })()`); if (!/^true,true/.test(r)) throw new Error(r); return r; });
await step('asks for the camera', async () => { await click('#btnTwo'); await sleep(500); await click('#btnVersus'); await sleep(3000); shot('question'); return tap(/while using|only this time|앱 사용 중/i); });
await step('camera on, body tracking ready', async () => { await until(open('#lobby'), 120, 'the lobby opens'); return ev(`(() => { const v = [...document.querySelectorAll('video')].find(v => v.videoWidth); return v ? v.videoWidth + 'x' + v.videoHeight : 'no picture'; })()`); });
await step('opens a room on the real server', async () => { await click('#lHost'); await until(`!!document.querySelector('#lStatus.ok')`, 40, 'the server answers'); return ev(`document.querySelector('#lStatus').textContent`); });
await step('share sheet', async () => { await click('#lShare'); await sleep(3500); const f = focus(); shot('share'); if (!/chooser|resolver|intentresolver/i.test(f)) throw new Error('in front: ' + f); await back(); if (!focus().includes(PKG)) await back(); });
await step('back: lobby to title', async () => { await back(); await until(open('#title'), 5, 'the title'); });
await step('a round alone', async () => { await ev(`(async () => { const w = ms => new Promise(r => setTimeout(r, ms)); document.querySelector('#btnOne').click(); await w(500); document.querySelector('#btnPve').click(); await w(500); document.querySelector('.chap[data-ch="0"]').click(); })()`); await until(`window.__G && __G.mode === 'play'`, 120, 'the game runs'); await sleep(4000); return ev(`new Promise(r => { let n = 0; const t = performance.now(), f = () => { n++; if (performance.now() - t > 3000) r((n / 3).toFixed(1) + ' pictures/s'); else requestAnimationFrame(f); }; f(); })`); });
await step('screen stays on', async () => { if (!/KEEP_SCREEN_ON/.test(adb('dumpsys window ' + PKG))) throw new Error('not kept on'); });
await step('back: pause', async () => { await back(); await until(open('#pause'), 5, 'the pause menu'); });
await step('a picture goes to the gallery', async () => { const r = await ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 40, 40); const b = await new Promise(r => c.toBlob(r, 'image/jpeg')); return (await import('./js/native.js')).savePicture(new File([b], 'a.jpg', { type: 'image/jpeg' })); })()`), q = adb('content query --uri content://media/external/images/media --projection _display_name:relative_path'); if (r !== true || !/hexa-comics/.test(q)) throw new Error(r + ' ' + q.slice(0, 150)); });
await step('back: title leaves the app', async () => { await click('#pQuit'); await sleep(1500); await until(open('#title'), 5, 'the title'); await back(); if (focus().includes(PKG)) throw new Error('still in front'); });
await step('comes back as it was', async () => { adb(`am start -n ${PKG}/.MainActivity`); await sleep(2500); await until(open('#title'), 5, 'the title'); });
await finish();
