"""Derive the new-simulation CCM manifest from tools/ccm/manifest.json.

Usage: python3 tools/ccm-v2/build_manifest.py

Only the course code/title, simulation ids, preview image and LLM captions differ.
Everything else (questions, choices, references, chat pages) is inherited, so the
two published courses stay comparable. Edit captions/*.md, then run this again.
"""
import copy
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / 'ccm/manifest.json'
CODE = 'ccm-heart-and-blood-v2'
TITLE = 'CCM：心臟的功能與血球的生成（新版模擬）'
SIMULATION_IDS = {'ccm-heart-v1': 'ccm-heart-v2', 'ccm-marrow-v1': 'ccm-blood-v2'}
PREVIEW = 'assets/heart-preview.png'
NOTES = [
    '本教材沿用 ccm-heart-and-blood 的頁面、題目與流程，只更換模擬、預覽圖與給 AI 的圖說。',
    '模擬為教材提供者 2026-12-23 的版本，檔名與雜湊見 simulation-source.json。',
    '預覽圖取自新版心臟模擬的第一格影片，裁成學生在模擬中看到的範圍。',
]


def caption(name):
    return (HERE / 'captions' / f'{name}.md').read_text().strip()


def build():
    manifest = copy.deepcopy(json.loads(BASE.read_text()))
    manifest['code'] = CODE
    manifest['title'] = TITLE
    manifest['sourceNotes'] = [*manifest['sourceNotes'], *NOTES]
    for page in manifest['pages']:
        settings = page['presentation']
        name = 'heart-preview'
        if 'simulationId' in settings:
            name = settings['simulationId'] = SIMULATION_IDS[settings['simulationId']]
        page['imageDescriptionForLLM'] = caption(name) + '\n\n' + caption('flow-note')
        for image in page['images']:
            image.clear()
            image.update(
                file=PREVIEW,
                mimeType='image/png',
                sha256=hashlib.sha256((HERE / PREVIEW).read_bytes()).hexdigest(),
                sourceSimulation='ccm-heart-v2',
            )
    return manifest


if __name__ == '__main__':
    (HERE / 'manifest.json').write_text(json.dumps(build(), ensure_ascii=False, indent=4) + '\n')
    print('Built', CODE)
