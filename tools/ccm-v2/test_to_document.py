import copy
import json
import unittest
from pathlib import Path

from to_document import convert

TOOLS = Path(__file__).resolve().parents[1]
MANIFESTS = [json.loads((TOOLS / name / 'manifest.json').read_text()) for name in ('ccm', 'ccm-v2')]


def back_to_manifest_pages(document, resources):
    """Read the content back out of the converted files, following only IDs and local keys."""
    data = {item['key']: item for group in resources.values() for item in group}
    blocks = {b['id']: b for p in document['pages'] for b in p['blocks']}
    position = {p['id']: i for i, p in enumerate(document['pages'])}
    questions = [[b['id'] for b in p['blocks'] if b['type'] == 'QUESTION'] for p in document['pages']]
    pages = []
    for page in document['pages']:
        settings = page['presentation']
        reading, *rest = settings['nodes']
        body, *media = reading['children']
        result = {
            'title': page['title'],
            'description': data[blocks[body['blockId']]['resourceId']]['content'],
            'caption': data[settings['contextTextIds'][0]]['content'],
            'images': [data[blocks[n['blockId']]['resourceId']]['sha256'] for n in media if n['kind'] == 'image'],
            'simulation': next((n['simulationId'] for n in media if n['kind'] == 'simulation'), None),
            'references': [], 'questions': [], 'choices': {},
            **{k: settings.get(k) for k in ('stage', 'mentalSet', 'chatEnabled', 'notice', 'preview', 'previewLabel')},
        }
        for node in rest:
            if node['kind'] == 'answer-reference':
                for r in node['references']:
                    index = position[r['pageId']]
                    result['references'].append((index, questions[index].index(r['questionBlockId']), r['label']))
            else:
                if node['input']['kind'] == 'text-choice':
                    result['choices'][str(len(result['questions']))] = node['input']['options']
                item = data[blocks[node['blockId']]['resourceId']]
                result['questions'].append((item['type'], node['label'], item['content']))
        pages.append(result)
    return pages


def expected(page):
    s = page['presentation']
    return {
        'title': page['title'], 'description': page['description'], 'caption': page['imageDescriptionForLLM'],
        'images': [i['sha256'] for i in page['images']], 'simulation': s.get('simulationId'),
        'references': [(r['pageIndex'], r['questionIndex'], r['label']) for r in s.get('answerReferences', [])],
        'questions': [(q['type'], q['label'], q['prompt']) for q in page['questions']],
        'choices': s.get('textChoices', {}),
        **{k: s.get(k) for k in ('stage', 'mentalSet', 'chatEnabled', 'notice', 'preview', 'previewLabel')},
    }


class ConvertTest(unittest.TestCase):
    def test_nothing_is_lost(self):
        for manifest in MANIFESTS:
            with self.subTest(manifest['code']):
                document, resources = convert(manifest)
                self.assertEqual((document['code'], document['title']), (manifest['code'], manifest['title']))
                self.assertEqual(back_to_manifest_pages(document, resources), [expected(p) for p in manifest['pages']])

    def test_ids_are_unique_and_stable(self):
        seen = set()
        for manifest in MANIFESTS:
            document, resources = convert(manifest)
            self.assertEqual((document, resources), convert(copy.deepcopy(manifest)))
            ids = []
            for page in document['pages']:
                nodes = page['presentation']['nodes']
                ids += [page['id'], *(b['id'] for b in page['blocks'])]
                ids += [n['id'] for n in [*nodes, *nodes[0]['children']]]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertFalse(seen & set(ids), 'the two courses must not share IDs')
            seen |= set(ids)

    def test_every_resource_is_used_once(self):
        for manifest in MANIFESTS:
            document, resources = convert(manifest)
            used = [b['resourceId'] for p in document['pages'] for b in p['blocks']]
            used += [key for p in document['pages'] for key in p['presentation']['contextTextIds']]
            self.assertEqual(sorted(used), sorted(r['key'] for group in resources.values() for r in group))

    def test_unknown_setting_is_rejected(self):
        manifest = copy.deepcopy(MANIFESTS[0])
        manifest['pages'][0]['presentation']['newSetting'] = True
        with self.assertRaises(ValueError):
            convert(manifest)


if __name__ == '__main__':
    unittest.main()
