"""Convert a CCM manifest to the version 2 material document. Writes files only.

Usage: python3 tools/ccm-v2/to_document.py [--material tools/ccm]

Contract: sciedu-api service/materials.tsp (DocumentInput). Output, in <material>/build/:
  document.json   DocumentInput whose resourceId values are local keys ("local:...")
  resources.json  the texts, media and questions to create first, listed by the same keys

An uploader must create the resources, replace every local key with the returned ID,
then save the document. presetId is omitted: chat pages cannot be published until a
preset is selected in the editor. Page, block and node IDs are derived from the course
code, so a rerun gives the same document. They can be saved to one course per backend.
"""
import argparse
import json
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAMESPACE = uuid.uuid5(uuid.NAMESPACE_URL, 'https://github.com/NYCU-SDC/sciedu-frontend/tools/ccm-v2')
PREVIEW_ALT = '心臟剖面靜態示意圖'
REFERENCE_TITLE = '本次學習回答整理'
# Every version 1 page setting is either copied as is or mapped below.
COPIED = {'stage', 'mentalSet', 'chatEnabled'}
OPTIONAL = {'preview', 'previewLabel'}
MAPPED = {'version', 'notice', 'simulationId', 'textChoices', 'answerReferences'}


def convert(manifest):
    code = manifest['code']
    resources = {'texts': [], 'media': [], 'questions': []}

    def make_id(*parts):
        return str(uuid.uuid5(NAMESPACE, '/'.join([code, *map(str, parts)])))

    def resource(kind, page, name, **data):
        key = f"local:{page['code']}/{name}"
        resources[kind].append({'key': key, **data})
        return key

    def question_block(page_index, question_index):
        return make_id(manifest['pages'][page_index]['code'], 'block', f'question-{question_index}')

    pages = []
    for page in manifest['pages']:
        settings = page['presentation']
        unknown = settings.keys() - COPIED - OPTIONAL - MAPPED
        if unknown or settings['version'] != 1:
            raise ValueError(f"{page['code']}: unsupported settings {sorted(unknown)}")
        blocks = []

        def block(kind, name, resource_id, required=False):
            block_id = make_id(page['code'], 'block', name)
            blocks.append({'id': block_id, 'type': kind, 'resourceId': resource_id, 'required': required})
            return block_id

        def node(kind, name, **data):
            return {'kind': kind, 'id': make_id(page['code'], 'node', name), **data}

        text = resource('texts', page, 'description', content=page['description'])
        children = [node('text', 'description', blockId=block('TEXT', 'description', text), format='markdown')]
        for i, image in enumerate(page['images']):
            media = resource('media', page, f'image-{i}', file=image['file'],
                             mimeType=image['mimeType'], sha256=image['sha256'])
            children.append(node('image', f'image-{i}', blockId=block('MEDIA', f'image-{i}', media),
                                 alt=PREVIEW_ALT, caption=''))
        if 'simulationId' in settings:
            children.append(node('simulation', 'simulation', simulationId=settings['simulationId']))
        nodes = [node('reading-group', 'reading', children=children)]

        references = settings.get('answerReferences', [])
        if references:
            nodes.append(node('answer-reference', 'answers', title=REFERENCE_TITLE, display='table', references=[{
                'pageId': make_id(manifest['pages'][r['pageIndex']]['code'], 'page'),
                'questionBlockId': question_block(r['pageIndex'], r['questionIndex']),
                'label': r['label'],
            } for r in references]))

        choices = settings.get('textChoices', {})
        for i, question in enumerate(page['questions']):
            key = resource('questions', page, f'question-{i}', type=question['type'], content=question['prompt'])
            nodes.append(node(
                'question', f'question-{i}',
                blockId=block('QUESTION', f'question-{i}', key, True),
                label=question['label'],
                input={'kind': 'text-choice', 'options': choices[str(i)]} if str(i) in choices else {'kind': 'text'},
            ))

        context = resource('texts', page, 'chat-context', content=page['imageDescriptionForLLM'])
        pages.append({
            'id': make_id(page['code'], 'page'),
            'title': page['title'],
            'blocks': blocks,
            'presentation': {
                'version': 2,
                **{key: settings[key] for key in sorted(COPIED)},
                **{key: settings[key] for key in sorted(OPTIONAL & settings.keys())},
                'notice': settings.get('notice'),
                'chatOverride': None,
                'contextTextIds': [context],
                'layout': {'reading': 'stacked', 'questions': 'column'},
                'nodes': nodes,
            },
        })
    document = {
        'schemaVersion': 2,
        'code': code,
        'title': manifest['title'],
        'presentation': {'version': 2, 'profile': 'ccm', 'navigation': 'stepper', 'chatAppearance': None},
        'pages': pages,
    }
    return document, resources


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--material', type=Path, default=HERE, help='Folder with manifest.json')
    folder = parser.parse_args().material.resolve()
    output = folder / 'build'
    output.mkdir(exist_ok=True)
    for name, data in zip(('document', 'resources'), convert(json.loads((folder / 'manifest.json').read_text()))):
        (output / f'{name}.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
        print('Wrote', output / f'{name}.json')
