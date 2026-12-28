// The Android app shows these very files. What a browser would do for them is done here instead, and nothing in here touches the web version.
const C = window.Capacitor, P = C && C.Plugins && C.Plugins.Phone;
export const APP = !!(P && C.isNativePlatform && C.isNativePlatform());
const WEB = 'https://baebae6ae.github.io/real_fps/';
// the address to give to others: inside the app the page's own address means nothing to another phone
export const PAGE = APP ? WEB : location.origin + location.pathname.replace(/index\.html$/, '');
export const NO_CAM = APP ? '폰 설정 → 앱 → 헥사 스트라이크 → 권한에서 카메라를 허용해 주세요.' : '카메라 권한을 허용했는지, https 주소로 접속했는지 확인해 주세요.';

const base64 = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(f); });
// true: it is in the phone's pictures. Phones before Android 10 get the share sheet
export async function savePicture(f) { const jpeg = await base64(f); try { await P.savePicture({ jpeg }); return true; } catch (e) { await P.share({ jpeg }); return false; } }

if (APP) {
  document.documentElement.classList.add('app');
  const put = (k, v) => Object.defineProperty(navigator, k, { value: v, configurable: true });
  put('canShare', d => !d.files || (d.files.length === 1 && d.files[0].type === 'image/jpeg'));
  put('share', async d => P.share(d.files ? { jpeg: await base64(d.files[0]) } : { title: d.title || '', text: [d.text, d.url].filter(Boolean).join('\n') }));
}

// The back button: closes what is on top by its own button, else pauses, else leaves. other() returns true when it did something
export function onBack(other) {
  if (!APP) return;
  const BTN = '.scan .ghost-btn, #book [data-k=close], .g-back, #cClose, #ivClose, #dClose, #gClose, #roul .tr-x, #party [data-do=close], #lBack, #rTitle, #pResume';
  addEventListener('phoneback', () => {
    const top = [...document.querySelectorAll(BTN)].find(b => { const r = b.getBoundingClientRect(); if (!r.width) return false; const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e && b.contains(e); });
    if (top) top.click(); else if (!other()) P.leave();
  });
}
