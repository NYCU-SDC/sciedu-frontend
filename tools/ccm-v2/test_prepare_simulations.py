import tempfile
import unittest
from pathlib import Path

import prepare_simulations as tool


def html(spec):
    return '<html><body><script>' + '\n'.join(spec['anchors']) + '</script></body></html>'


class PrepareTest(unittest.TestCase):
    def test_only_inserts_the_bridge(self):
        for spec in tool.SIMULATIONS:
            source = html(spec)
            before, after = source.split('</body>')
            packaged = tool.package(source, spec)
            self.assertTrue(packaged.startswith(before) and packaged.endswith('</body>' + after))
            self.assertEqual(packaged.count(f'"sciedu-{spec["id"]}"'), 1)
            self.assertNotRegex(packaged, r'__[A-Z]+__')

    def test_rejects_missing_or_repeated_anchor(self):
        for spec in tool.SIMULATIONS:
            for anchor in spec['anchors']:
                for source in (html(spec).replace(anchor, ''), html(spec).replace(anchor, anchor * 2)):
                    with self.assertRaises(ValueError):
                        tool.package(source, spec)

    def test_rejects_external_assets(self):
        spec = tool.SIMULATIONS[0]
        with self.assertRaises(ValueError):
            tool.package(html(spec).replace('<body>', '<body><img src="https://example.com/a.png">'), spec)

    def test_one_bad_file_writes_nothing(self):
        with tempfile.TemporaryDirectory() as folder:
            source, root = Path(folder, 'source'), Path(folder, 'root')
            source.mkdir()
            good, bad = tool.SIMULATIONS
            (source / good['source']).write_text(html(good))
            (source / bad['source']).write_text('<html><body></body></html>')
            with self.assertRaises(ValueError):
                tool.prepare(source, root, Path(folder, 'record.json'))
            self.assertFalse(root.exists() or Path(folder, 'record.json').exists())


if __name__ == '__main__':
    unittest.main()
