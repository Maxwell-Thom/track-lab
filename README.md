# Track Lab

Build Hot Wheels and wooden-train layouts on a phone: https://maxwell-thom.github.io/track-lab/

* `app.js` the controls, `model.js` the rules (joints, variants, warnings, loop finishing), `view.js` the 3D, `icons.js` the shapes
* `catalog/` every piece: mesh, picture, print file for each hand. Written by `tracklab/tools/export_catalog.py`, which also proves the meshes equal the print files
* `tools/thumbs.py` retakes the pictures, `tools/stamp.py` stamps a new version (run it before every push)

Koaxke's models are for personal use and are never published here: the one bridge of his is a plain stand-in.
