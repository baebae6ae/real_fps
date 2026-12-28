// The Android app's icons, drawn from icons/icon.svg: node tools/icons.js (needs Playwright). Only for a change of the icon.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..'), RES = R + '/app/android/app/src/main/res', svg = fs.readFileSync(R + '/icons/icon.svg', 'utf8');
const [head, tail] = [svg.indexOf('<g stroke='), svg.lastIndexOf('</svg>')], defs = svg.slice(svg.indexOf('<defs>'), svg.indexOf('</defs>') + 7), art = svg.slice(head, tail), rays = svg.slice(svg.indexOf('</defs>') + 7, head);
// an adaptive icon is 108 units wide, of which the phone shows the middle 72: 768 around our 512
const layer = s => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-128 -128 768 768">${s}</svg>`;
const back = layer(defs + '<rect x="-128" y="-128" width="768" height="768" fill="#ffd91a"/><g transform="translate(-128 -128) scale(1.5)">' + rays + '</g>'), front = layer(defs + art);
const mono = layer('<g stroke="#fff" fill="none" transform="translate(-51 -51) scale(1.2)"><polygon points="256,148 350,202 350,310 256,364 162,310 162,202" stroke-width="28" stroke-linejoin="round"/><path d="M256 100v64M256 348v64M100 256h64M348 256h64" stroke-width="26"/><path d="M276 184 212 268h38l-16 62 68-88h-38z" fill="#fff" stroke="none"/></g>');
const round = svg.replace('<svg ', '<svg style="border-radius:50%" '), soft = svg.replace('<svg ', '<svg style="border-radius:20%" ');
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  const put = async (s, px, file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); await p.setViewportSize({ width: px, height: px }); await p.setContent(`<style>*{margin:0}svg{display:block;width:${px}px;height:${px}px}</style>${s}`); await p.screenshot({ path: file, omitBackground: true }); };
  for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
    const m = `${RES}/mipmap-${d}/`; await put(soft, 48 * k, m + 'ic_launcher.png'); await put(round, 48 * k, m + 'ic_launcher_round.png');
    for (const [s, n] of [[back, 'background'], [front, 'foreground'], [mono, 'monochrome']]) await put(s, 108 * k, `${m}ic_launcher_${n}.png`);
  }
  await put(svg, 512, R + '/app/store/icon-512.png'); await b.close();
})();
