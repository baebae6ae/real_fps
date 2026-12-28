// "QR 찍고 참가": looks for a room's QR code in the camera picture. Uses the phone's own reader where there is one, else jsQR.
import { readLink } from './room.js';

// stream: a back camera that is already on. Gives { kind, secret }, or null when the player gave up
export function scanQR(stream = null) {
  return new Promise(res => {
    const box = document.createElement('div'); box.className = 'selfie scan';
    box.innerHTML = '<div class="sf-in"><h4>QR 찍기</h4><div class="sf-pic"><video playsinline muted autoplay></video><i></i></div><p>친구 화면의 QR을 네모 안에 비춰 주세요.</p><button class="ghost-btn">그만두기</button></div>';
    document.body.append(box); const v = box.querySelector('video'), p = box.querySelector('p'); let own = null, over = false, t = 0;
    const done = r => { if (over) return; over = true; clearTimeout(t); if (own) own.getTracks().forEach(k => k.stop()); v.srcObject = null; box.remove(); res(r); };
    box.querySelector('button').onclick = () => done(null);
    (async () => {
      try { if (!stream) { own = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); if (over) { own.getTracks().forEach(k => k.stop()); return; } } v.srcObject = stream || own; await v.play().catch(() => {}); }
      catch (e) { p.textContent = '카메라를 켤 수 없어요. 카메라 권한을 허용했는지 봐 주세요.'; return; }
      let det = null, js = null; try { if (window.BarcodeDetector && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) det = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { /* jsQR then */ }
      if (!det) try { js = (await import('../lib/jsqr/jsqr.min.mjs')).default; } catch (e) { p.textContent = 'QR 읽기를 불러오지 못했어요. 폰의 기본 카메라로 QR을 찍어 주세요.'; return; }
      const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); let n = 0;
      const look = async () => {
        if (over) return; const w = v.videoWidth, h = v.videoHeight; let text = '';
        if (w && h) try {
          // what the square shows, and every third time the whole picture
          const s = Math.min(w, h), all = n++ % 3 === 2, sw = all ? w : s, sh = all ? h : s, k = Math.min(1, (all ? 800 : 560) / Math.max(sw, sh)); c.width = Math.round(sw * k); c.height = Math.round(sh * k); x.drawImage(v, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, c.width, c.height);
          if (det) { const r = await det.detect(c); text = r.length ? r[0].rawValue : ''; } else if (js) { const d = x.getImageData(0, 0, c.width, c.height), r = js(d.data, c.width, c.height, { inversionAttempts: 'dontInvert' }); text = r ? r.data : ''; }
        } catch (e) { if (det) { det = null; try { js = (await import('../lib/jsqr/jsqr.min.mjs')).default; } catch (x) { /* asks again */ } } /* the phone's own reader is there but does not work */ }
        if (over) return; const r = text && readLink(text); if (r) { box.classList.add('got'); t = setTimeout(() => done(r), 260); return; }
        if (text) p.textContent = '이 게임의 방 QR이 아니에요.'; t = setTimeout(look, 140);
      };
      look();
    })();
  });
}
