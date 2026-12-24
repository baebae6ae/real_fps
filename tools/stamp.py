#!/usr/bin/env python3
"""Run before every deploy. Puts a fingerprint of each file into its address (gun.js?v=ab12cd34), so a phone that visited
before fetches exactly the files that changed instead of using its saved old ones. `--check` only reports.
index.html carries the version of the whole site and version.txt holds the newest one: a page that is behind reloads itself."""
import hashlib, json, pathlib, re, sys
R = pathlib.Path(__file__).resolve().parent.parent
h = lambda *b: hashlib.sha256(b''.join(b)).hexdigest()[:8]
raw = lambda p: (R / p).read_bytes()
js = {f'js/{p.name}': h(p.read_bytes()) for p in sorted((R / 'js').glob('*.js'))}
js['js/pose.js'] = h(*(raw(f'js/{n}.js') for n in ('pose', 'pose-worker', 'people')))   # it starts the worker with its own fingerprint
css, guns = h(raw('css/style.css')), h(*(p.read_bytes() for p in sorted((R / 'img/guns').glob('*.webp'))))
s = old = (R / 'index.html').read_text()
def sub(pat, new):
    global s
    s, n = re.subn(pat, new, s)
    assert n, f'not found in index.html: {pat}'
sub(r'(<script type="importmap">).*?(</script>)', lambda m: m[1] + json.dumps({'imports': {f'./{k}': f'./{k}?v={v}' for k, v in js.items()}}, separators=(',', ':')) + m[2])
sub(r'((?:href|src)=")(js/[\w-]+\.js)(?:\?v=\w+)?"', lambda m: f'{m[1]}{m[2]}?v={js[m[2]]}"')
sub(r'(css/style\.css)(?:\?v=\w+)?"', rf'\1?v={css}"')
sub(r'(img/guns/[\w-]+\.webp)(?:\?v=\w+)?"', rf'\1?v={guns}"')
sub(r"guns: '\w*'", f"guns: '{guns}'")
sub(r"site: '\w*'", "site: ''")
site = h(s.encode()); s = s.replace("site: ''", f"site: '{site}'")
v = R / 'version.txt'; same = s == old and v.exists() and v.read_text().strip() == site
if '--check' in sys.argv: sys.exit(0 if same else 'fingerprints are out of date: run tools/stamp.py')
(R / 'index.html').write_text(s); v.write_text(site + '\n'); print(site, 'unchanged' if same else 'updated')
