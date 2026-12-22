"""Pictures of every piece and example, taken with the app's own 3D view, so the catalogue looks like the layout.

    python tools/thumbs.py [--three <folder with three/>] [--only text]

Needs Chrome and Playwright. Serves a copy of the site locally; three.js comes from --three (an npm install) if
the CDN can't be reached. Rewrites catalog/thumbs/*.jpg, catalog/examples/*.jpg and their paths in catalog.json."""
import argparse, base64, functools, hashlib, http.server, json, shutil, sys, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
R = Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser(); ap.add_argument("--three", default="/tmp/vt/site/node_modules"); ap.add_argument("--only", default="")
a = ap.parse_args()
tmp = Path(tempfile.mkdtemp()); shutil.copytree(R, tmp / "s", ignore=shutil.ignore_patterns(".git", "files", "projects")); S = tmp / "s"
if Path(a.three).exists():
    (S / "node_modules").symlink_to(a.three); h = S / "index.html"; h.write_text(h.read_text().replace("https://cdn.jsdelivr.net/npm/three@0.170.0/", "./node_modules/three/"))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *x): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(S))); threading.Thread(target=srv.serve_forever, daemon=True).start()
cat = json.loads((R / "catalog/catalog.json").read_text())
def put(rel, url):
    f = R / "catalog" / rel; f.write_bytes(base64.b64decode(url.split(",", 1)[1])); return f"{rel}?v={hashlib.sha1(f.read_bytes()).hexdigest()[:8]}"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=shutil.which("google-chrome") or None, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 700, "height": 700}); pg.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); pg.wait_for_selector("#loader.done", timeout=120000); pg.wait_for_timeout(1500)
    shot = """async ([w,h])=>{const v=__tl.view;const all=()=>v.objs.size===__tl.L.pieces.length&&__tl.L.pieces.every(p=>v.objs.has(p.uid));for(let i=0;i<200&&!all();i++)await new Promise(r=>setTimeout(r,60));await new Promise(r=>setTimeout(r,180));const o=[...v.objs.values()][0],e=v.objs.size===1&&__tl.L.e(__tl.L.pieces[0]);if(e&&e.type==='lift')v.pose(o,v.mechs[e.id],[38]);v.lights();return v.thumb(w,h)}"""
    for e in cat["pieces"]:
        if a.only and a.only.lower() not in e["name"].lower(): continue
        pg.evaluate("""e=>{const m=[[1,0,0,0],[0,1,0,0],[0,0,1,-e.stands],[0,0,0,1]];__tl.open({name:'t',pieces:[{uid:'t-'+e.id,ref:{piece:e.id,gen:e.gen,params:e.params},mirror:!!e.default_mirror,matrix:m,anchor:null}]})}""", e)
        e["thumb"] = put(f"thumbs/{e['id']}.jpg", pg.evaluate(shot, [360, 270])); (R / "catalog/thumbs" / f"{e['id']}.png").unlink(missing_ok=True)
    for x in cat["examples"]:
        pg.evaluate("id=>__tl.openExample(__tl.CAT.examples.find(x=>x.id===id))", x["id"]); pg.wait_for_timeout(900)
        x["thumb"] = "catalog/" + put(f"examples/{x['id']}.jpg", pg.evaluate(shot, [360, 270]))
    b.close()
(R / "catalog/catalog.json").write_text(json.dumps(cat, indent=0)); shutil.rmtree(tmp); print(len(cat["pieces"]), "pieces,", len(cat["examples"]), "examples")
