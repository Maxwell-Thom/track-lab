"""Run before every push: stamps index.html and version.json with a hash of the app and the catalogue, so
phones notice a new version (app.js checkVersion) and never mix old and new files.   python tools/stamp.py"""
import hashlib, json, re
from pathlib import Path
R = Path(__file__).resolve().parent.parent
h = (R / "index.html").read_text()
h = re.sub(r'(<meta name="build" content=")\w*', r'\g<1>0', re.sub(r'((?:app|model|view|nav|find|mech|mend|plan|icons)\.(?:js|css))\?v=\w+', r'\1?v=0', h))
v = hashlib.sha1(h.encode() + b"".join((R / f).read_bytes() for f in ("app.js", "app.css", "model.js", "view.js", "nav.js", "find.js", "mech.js", "mend.js", "plan.js", "icons.js", "catalog/catalog.json"))).hexdigest()[:8]
h = re.sub(r'(<meta name="build" content=")0', rf'\g<1>{v}', h).replace("?v=0", f"?v={v}")
(R / "index.html").write_text(h); (R / "version.json").write_text(json.dumps({"v": v}) + "\n")
print(v)
