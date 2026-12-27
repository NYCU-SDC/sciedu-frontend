"""Validate the new-simulation CCM course without the private source files."""
import base64
import hashlib
import json
import re
from pathlib import Path

from build_manifest import BASE, CODE, SIMULATION_IDS, build
from prepare_simulations import ASSET, SIMULATIONS

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
manifest = json.loads((HERE / 'manifest.json').read_text())
base = json.loads(BASE.read_text())
sha = lambda raw: hashlib.sha256(raw).hexdigest()

assert manifest == build(), 'manifest.json is stale; run build_manifest.py'
assert manifest['code'] == CODE != base['code'] and manifest['title'] != base['title']

# The comparison is only meaningful while everything except the simulations matches.
assert len(manifest['pages']) == len(base['pages']) == 7
for page, old in zip(manifest['pages'], base['pages']):
    changed = {key for key in page.keys() | old.keys() if page.get(key) != old.get(key)}
    assert changed <= {'imageDescriptionForLLM', 'images', 'presentation'}, (page['code'], changed)
    settings = dict(old['presentation'])
    if 'simulationId' in settings:
        settings['simulationId'] = SIMULATION_IDS[settings['simulationId']]
    assert page['presentation'] == settings, page['code']
    for image in page['images']:
        assert sha((HERE / image['file']).read_bytes()) == image['sha256']

# Captions are sent with every chat turn. prepareMaterialMessage.ts stops above 64,000 bytes.
captions = sum(len(page['imageDescriptionForLLM'].encode()) for page in manifest['pages'])
assert captions < 32_000, captions

# Limits of the version 2 document contract (sciedu-api service/materials.tsp), so this
# course can be converted later without rewriting its content.
assert len(manifest['code']) <= 100 and len(manifest['title']) <= 200
for index, page in enumerate(manifest['pages']):
    settings = page['presentation']
    assert 0 < len(page['title']) <= 200 and page['description'].strip()
    assert len(settings.get('previewLabel', '')) <= 200
    # One reading card holds the text plus either the preview image or the simulation.
    assert bool(page['images']) != ('simulationId' in settings), page['code']
    assert bool(settings.get('preview')) == bool(page['images'])
    assert all(0 < len(question['label']) <= 200 for question in page['questions'])
    for choices in settings.get('textChoices', {}).values():
        assert 2 <= len(choices) <= 10 and all(0 < len(choice) <= 100 for choice in choices)
    references = settings.get('answerReferences', [])
    assert len(references) <= 12
    for reference in references:
        assert reference['pageIndex'] < index and 0 < len(reference['label']) <= 200
        assert reference['questionIndex'] < len(manifest['pages'][reference['pageIndex']]['questions'])

records = json.loads((HERE / 'simulation-source.json').read_text())
assert [r['id'] for r in records] == [s['id'] for s in SIMULATIONS] == list(SIMULATION_IDS.values())
for record, spec in zip(records, SIMULATIONS):
    raw = (ROOT / record['output']).read_bytes()
    html = raw.decode()
    assert sha(raw) == record['outputSha256']
    assert [sha(base64.b64decode(a)) for a in ASSET.findall(html)] == record['embeddedAssetSha256']
    assert html.count(json.dumps('sciedu-' + spec['id'])) == 1, 'bridge missing'
    # The caption explains, and the player accepts, exactly the views the bridge reports.
    text = (HERE / 'captions' / f"{spec['id']}.md").read_text()
    player = (ROOT / 'src/features/courses/player/presentation.ts').read_text()
    listed = re.search(rf'"{spec["id"]}": \[([^\]]+)\]', player)
    assert all(f'{view} 為' in text for view in spec['views']), spec['id']
    assert re.findall(r'"([^"]+)"', listed[1]) == spec['views'], spec['id']
print(f'CCM new simulations validated: 7 pages, 12 TEXT questions, 2 simulations, {captions} caption bytes')
