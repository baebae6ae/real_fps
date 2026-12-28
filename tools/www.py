#!/usr/bin/env python3
"""Puts the game's files, the very ones of the web version, into app/www, from where Capacitor packs them into the Android app.
Two differences: the typefaces come along (app/fonts) instead of being asked from Google Fonts, and 러시안룰렛 stays out
(the Play Store forbids apps that make light of self-harm; the web version keeps it)."""
import pathlib, re, shutil
R = pathlib.Path(__file__).resolve().parent.parent; W = R / 'app/www'
if W.exists(): shutil.rmtree(W)
W.mkdir(parents=True)
for n in ('index.html', 'version.txt', 'manifest.webmanifest', 'privacy.html'): shutil.copy2(R / n, W / n)
for d in ('audio', 'css', 'icons', 'img', 'js', 'lib'): shutil.copytree(R / d, W / d)
shutil.copytree(R / 'app/fonts', W / 'fonts')
s, n = re.subn(r'<link rel="preconnect"[^>]*>\n|<link href="https://fonts\.googleapis\.com[^>]*>', lambda m: '' if 'preconnect' in m[0] else '<link rel="stylesheet" href="fonts/fonts.css">', (W / 'index.html').read_text())
assert n == 3 and 'fonts/fonts.css' in s, 'the Google Fonts lines in index.html have changed'
def cut(s, pat, new=''):
    s, k = re.subn(pat, new, s, flags=re.S); assert k == 1, f'{k} times in the web version: {pat}'
    return s
for pat in (r'<!-- =+ RUSSIAN ROULETTE =+ -->\n<div id="roul".*?\n</div>\n', r'\n *<button id="pmRoul".*?</button>', r'\n *<li><b>러시안룰렛</b>[^\n]*', ' · 러시안룰렛'): s = cut(s, pat)
m = cut((W / 'js/medals.js').read_text(), r"\['roul1',[^\]]*\], ")
(W / 'index.html').write_text(s); (W / 'js/medals.js').write_text(m)
(W / 'js/roulette.js').write_text('export const createRoulette = () => ({ start() {}, stop() {} });\n')
for p in W.glob('audio/ru_*'): p.unlink()
assert '룰렛' not in s + m
print('app/www', sum(1 for p in W.rglob('*') if p.is_file()), 'files', round(sum(p.stat().st_size for p in W.rglob('*') if p.is_file()) / 1e6, 1), 'MB')
