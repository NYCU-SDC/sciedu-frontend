# CCM simulation source and asset provenance (2026-12-23 version)

Provided by the SciEdu material owner on 2026-12-23:

- `q1-m1-heart-pump-simulation_心臟輸送_20261223.html` → `heart.html`
- `q1-m2-blood-formation-simulation_血液生成_20261223.html` → `blood.html`

Packaged by `tools/ccm-v2/prepare_simulations.py`. The supplied HTML is unchanged except for one script inserted before `</body>`. Original HTML, output and embedded asset hashes are recorded in `tools/ccm-v2/simulation-source.json`.

The added script reports which view is open and lets the course player restore or reset it. It loads nothing and sends nothing except the view name to the embedding page. A separate license document was not supplied; this notice does not grant or invent an additional license. The hemoglobin model is labelled PDB 2HHB in the supplied file.
