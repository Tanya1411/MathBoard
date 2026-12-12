"""Check the release identifiers before publishing. Run from any directory."""
from pathlib import Path
import re
root = Path(__file__).resolve().parent
board = (root / 'board.html').read_text(encoding='utf-8')
index = (root / 'index.html').read_text(encoding='utf-8')
site = (root / 'site.js').read_text(encoding='utf-8')
sw = (root / 'sw.js').read_text(encoding='utf-8')
patterns = {
    'board title': (board, r'<title>MathBoard — математична дошка v(\d+)</title>'),
    'website footer': (index, r'сайт v(\d+) / дошка v\d+'),
    'board footer': (index, r'сайт v\d+ / дошка v(\d+)'),
    'website script': (index, r'site\.js\?v=(\d+)'),
    'feedback report': (site, r'Сайт v(\d+) / дошка v\d+'),
    'feedback board': (site, r'Сайт v\d+ / дошка v(\d+)'),
    'service worker cache': (sw, r"CACHE=PREFIX\+'v(\d+)-site\d+'"),
}
versions = {}
for name, (source, pattern) in patterns.items():
    match = re.search(pattern, source)
    assert match, f'Missing {name}'
    versions[name] = match[1]
    print(f'{name}: v{match[1]}')
assert len(set(versions.values())) == 1, versions
v = versions['board title']
assert set(re.findall(r'site\.js\?v=(\d+)', sw)) == {v}, 'Stale script cache key'
assert '"./board"' in sw and './board.html' in sw, 'Board route missing'
print('PASS: release identifiers and board route')
