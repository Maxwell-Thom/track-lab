"""Run before every push: stamps index.html and version.json with a hash of the app and the catalogue, so
phones notice a new version (app.js checkVersion) and never mix old and new files.   python tools/stamp.py"""
import hashlib, json, re
from pathlib import Path
R = Path(__file__).resolve().parent.parent
h = re.sub(r'content="[^"]*">\n<title>', 'content="0">\n<title>', re.sub(r'(app\.(?:js|css))\?v=\w+', r'\1?v=0', (R / "index.html").read_text()))
v = hashlib.sha1(h.encode() + b"".join((R / f).read_bytes() for f in ("app.js", "app.css", "catalog/catalog.json"))).hexdigest()[:8]
h = h.replace('content="0">\n<title>', f'content="{v}">\n<title>')
h = re.sub(r'(app\.(?:js|css))\?v=0', rf'\1?v={v}', h)
(R / "index.html").write_text(h); (R / "version.json").write_text(json.dumps({"v": v}) + "\n")
print(v)
