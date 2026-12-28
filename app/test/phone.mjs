// Installs the app on the virtual phone and plays with it: the start, the camera question, a room on the real server, sharing, a round, back.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDP = createRequire(import.meta.url)('chrome-remote-interface'), PKG = 'io.github.baebae6ae.hexastrike', apk = process.argv[2];
let last = ''; const sh = c => execSync(c, { maxBuffer: 1e8, timeout: 60000 }), adb = c => { try { return sh(`adb shell "${c}"`).toString(); } catch (e) { last = String(e.stderr || e.message).slice(0, 200); return ''; } }, sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync('out', { recursive: true }); const res = [], errs = []; let no = 0;
const shot = n => { try { fs.writeFileSync(`out/${String(++no).padStart(2, '0')}-${n}.png`, sh('adb exec-out screencap -p')); } catch (e) { /* goes on */ } };
const finish = async () => { await sheet().catch(e => errs.push('pictures: ' + e.message)); try { fs.writeFileSync('out/logcat.txt', sh('adb logcat -d')); } catch (e) { /* none */ } const bad = res.filter(r => !r[0]); console.log(`::notice title=phone::${res.map(r => `${r[0] ? 'ok' : 'BAD'} ${r[1]}${r[2] ? ` (${r[2]})` : ''}`).concat(errs.slice(0, 8).map(e => 'ERROR ' + e)).join('%0A').replace(/\n/g, ' ').slice(0, 4000)}`); process.exit(bad.length || errs.length ? 1 : 0); };
const crash = () => { const l = adb('logcat -d -b crash,main'); return (l.match(/FATAL EXCEPTION[\s\S]{0,900}/) || l.match(/[^\n]*(Fatal signal|has died|lowmemorykiller: Kill)[^\n]*/g)?.slice(0, 4) || ['no crash noted']).toString().replace(/^.*?AndroidRuntime: /gm, ''); };
setTimeout(() => { res.push([false, "took too long"]); finish(); }, 12 * 60000).unref();
// with PICS set, one sheet of small pictures travels in the run's notes, in pieces (for machines that cannot fetch the full ones)
const sheet = async () => { if (!process.env.PICS) return; const sharp = createRequire(import.meta.url)('sharp'), f = fs.readdirSync('out').filter(n => /launch|camera-on|share\.|round\.|pause|question/.test(n)), W = 150, H = 334, N = 7, g = [];
  for (const [i, n] of f.entries()) g.push({ input: await sharp('out/' + n).resize(W, H, { fit: 'inside' }).toBuffer(), left: (i % N) * W, top: (i / N | 0) * H });
  let q = 63, b; do { b = await sharp({ create: { width: W * N, height: H * Math.ceil(f.length / N), channels: 3, background: '#000' } }).composite(g).webp({ quality: q }).toBuffer(); q -= 6; } while (b.length > 26000 && q > 3);
  const t = b.toString('base64'); for (let k = 0; k * 4000 < t.length && k < 9; k++) console.log(`::notice title=pics${k}::${t.slice(k * 4000, k * 4000 + 4000)}`); };
const step = async (n, f) => { try { res.push([true, n, await f() || '']); } catch (e) { res.push([false, n, String(e.message || e).split('\n')[0].slice(0, 300)]); } res.at(-1)[2] += ' <' + focus().replace(/^.*u0 |}.*$/g, '').split('/').pop().split('.').pop() + '>'; console.log(res.at(-1)); shot(n.replace(/\W+/g, '-')); };

const focus = () => (adb('dumpsys window').match(/mCurrentFocus=(.*)/) || [])[1] || '', back = async () => { adb('input keyevent 4'); await sleep(1500); };
process.on('uncaughtException', e => { console.log('::notice title=phone::stopped: ' + String(e.stderr || '') + (e.message + ' ' + notes.join(' | ')).replace(/\s+/g, ' ').slice(0, 1500)); process.exit(1); });
const notes = [], note = t => { notes.push(t.trim().replace(/\s+/g, ' ').slice(0, 220)); console.log(t); };
for (let i = 0; i < 20 && !/launcher/i.test(focus()); i++) await sleep(3000);   // a phone that is still starting up puts its home screen over the app
await sleep(8000); note('home: ' + focus());
for (let i = 0; ; i++) try { sh(`adb install -r ${apk}`); break; } catch (e) { note('install: ' + (e.stderr || e.message)); if (i > 5) throw e; await sleep(10000); } if (!process.env.FIRST) adb('settings put secure immersive_mode_confirmations confirmed');
adb(`pm grant ${PKG} android.permission.CAMERA`);
adb('logcat -c'); const start = async () => { for (let i = 0; i < 4; i++) { note(adb(`am start -W -n ${PKG}/.MainActivity`) + last); await sleep(6000); note(focus() + ' pid ' + adb(`pidof ${PKG}`)); if (focus().includes(PKG)) break; } };
await start(); shot('launch');
let c, why = ''; const connect = async () => { c = null; for (let i = 0; i < 20 && !c; i++) try {
  const pid = adb(`pidof ${PKG}`).trim(); sh(`adb forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
  const t = (await CDP.List({ port: 9222 })).find(x => x.type === 'page'); c = await CDP({ port: 9222, target: t.webSocketDebuggerUrl, local: true });
} catch (e) { why = e.message; await sleep(3000); } if (c) await c.Runtime.enable(); };
await connect();
if (!c) { res.push([false, "the app is not running", [why.slice(0, 200), last, focus(), crash(), ...notes, ...(adb('logcat -d -b system,events').match(new RegExp('[^\\n]*(am_kill|am_proc_died|am_crash|am_anr|Process|WIN DEATH)[^\\n]*' + PKG + '[^\\n]*', 'g')) || []).slice(0, 8), 'pictures: ' + fs.readdirSync('out').join(' ')].join(" | ")]); await finish(); }
const { Runtime } = c; Runtime.exceptionThrown(e => errs.push((e.exceptionDetails.exception?.description || e.exceptionDetails.text).slice(0, 300)));
Runtime.consoleAPICalled(e => { if (e.type === 'error') { const t = e.args.map(a => a.value ?? a.description).join(' '); if (!/XNNPACK/.test(t)) errs.push(t.slice(0, 300)); } });
const ev = async x => { const r = await Promise.race([c.Runtime.evaluate({ expression: x, awaitPromise: true, returnByValue: true, userGesture: true }), sleep(40000).then(() => { throw new Error('no answer: ' + x.slice(0, 80)); })]); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
const until = async (x, s, what) => { for (const t = Date.now(); Date.now() - t < s * 1000; await sleep(500)) if (await ev(x)) return; throw new Error('never: ' + (what || x)); };
const click = q => ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); if (!e) throw new Error('missing ' + ${JSON.stringify(q)}); e.click(); })()`), open = q => `(() => { const e = document.querySelector('${q}'); return !!e && !e.classList.contains('hidden') && e.getBoundingClientRect().width > 0; })()`;
// answers the system's own question by tapping the button with this text
const tap = async re => { for (let i = 0; i < 8; i++) { adb('uiautomator dump /sdcard/u.xml'); const m = [...adb('cat /sdcard/u.xml').matchAll(/text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)].find(m => re.test(m[1])); if (m) { adb(`input tap ${(+m[2] + +m[4]) / 2 | 0} ${(+m[3] + +m[5]) / 2 | 0}`); return m[1]; } await sleep(1500); } throw new Error('no such question on the screen; in front: ' + focus() + ' ' + adb('uiautomator dump /sdcard/u.xml').slice(0, 80)); };

await step('starts', async () => { await until(`!document.getElementById('load')`, 120, 'the loading picture goes away'); return ev(`navigator.userAgent.match(/Chrome\\/[\\d.]+/)[0] + ' ' + innerWidth + 'x' + innerHeight + ' ' + location.origin`); });
await step('knows it is the app, own typefaces', async () => { const r = await ev(`(async () => { await document.fonts.load('20px "Black Han Sans"', '불'); return [document.documentElement.classList.contains('app'), document.fonts.check('20px "Black Han Sans"', '불'), [...document.fonts].filter(f => f.status === 'loaded').length].join(); })()`); if (!/^true,true/.test(r)) throw new Error(r); return r; });
await step('camera on, body tracking ready', async () => { await click('#btnTwo'); await sleep(500); await click('#btnVersus'); await until(open('#lobby'), 90, 'the lobby opens'); return ev(`(() => { const v = [...document.querySelectorAll('video')].find(v => v.videoWidth); return v ? v.videoWidth + 'x' + v.videoHeight : 'no picture'; })()`); });
await step('opens a room on the real server', async () => { await click('#lHost'); await until(`!!document.querySelector('#lStatus.ok')`, 40, 'the server answers'); return ev(`document.querySelector('#lStatus').textContent`); });
await step('share sheet', async () => { await click('#lShare'); await sleep(3500); const f = focus(); shot('share'); if (!/chooser|resolver|intentresolver/i.test(f)) throw new Error('in front: ' + f); await back(); if (!focus().includes(PKG)) await back(); });
await step('back: lobby to title', async () => { await back(); await until(open('#title'), 5, 'the title'); });
await step('a round alone', async () => { await ev(`(async () => { const w = ms => new Promise(r => setTimeout(r, ms)); document.querySelector('#btnOne').click(); await w(500); document.querySelector('#btnPve').click(); await w(500); document.querySelector('.chap[data-ch="0"]').click(); })()`); await until(`window.__G && __G.mode === 'play'`, 120, 'the game runs'); await sleep(4000); shot('round'); return ev(`new Promise(r => { let n = 0; const t = performance.now(), f = () => { n++; if (performance.now() - t > 3000) r((n / 3).toFixed(1) + ' pictures/s'); else requestAnimationFrame(f); }; f(); })`); });
await step('screen stays on', async () => { if (!/KEEP_SCREEN_ON/.test(adb('dumpsys window ' + PKG))) throw new Error('not kept on'); });
await step('back: pause', async () => { await back(); await until(open('#pause'), 5, 'the pause menu'); });
await step('a picture goes to the gallery', async () => { const r = await ev(`(async () => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 40, 40); const b = await new Promise(r => c.toBlob(r, 'image/jpeg')); return (await import('./js/native.js')).savePicture(new File([b], 'a.jpg', { type: 'image/jpeg' })); })()`), q = adb('content query --uri content://media/external/images/media --projection _display_name:relative_path'); if (r !== true || !/hexa-comics/.test(q)) throw new Error(r + ' ' + q.slice(0, 150)); });
await step('back: title leaves the app', async () => { await click('#pQuit'); await sleep(1500); await until(open('#result'), 5, 'the result'); await back(); await until(open('#title'), 5, 'the title'); await back(); if (focus().includes(PKG)) throw new Error('still in front'); });
await step('comes back as it was', async () => { adb(`am start -n ${PKG}/.MainActivity`); await sleep(2500); await until(open('#title'), 5, 'the title'); });
await step('first time: asks for the camera', async () => {
  adb(`pm revoke ${PKG} android.permission.CAMERA`); adb(`am force-stop ${PKG}`); await sleep(1500); await start(); await connect(); if (!c) throw new Error('not running'); await until(`!document.getElementById('load')`, 60, 'the loading picture goes away');
  await click('#btnTwo'); await sleep(500); await click('#btnVersus'); await sleep(3000); shot('question'); const t = await tap(/while using|only this time|앱 사용 중/i); await until(open('#lobby'), 90, 'the lobby opens'); return t; });
await finish();
