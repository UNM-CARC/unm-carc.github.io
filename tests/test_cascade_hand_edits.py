import copy
import io
from contextlib import redirect_stdout
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import cascade_sync as cs

OLD, NEW, HAND = b'<p>old</p>', b'<p>new</p>', b'<p>typed into Cascade</p>'


class FakeCascade:
    """Holds File assets by id and records every write."""

    def __init__(self, files):
        self.files, self.writes = files, []

    def read(self, kind, ident):
        return copy.deepcopy({'file': self.files[ident]})

    def edit(self, asset):
        self.writes.append(('edit', asset['file']['id']))
        self.files[asset['file']['id']] = asset['file']

    def create(self, kind, spec):
        ident = f'new-{len(self.writes)}'
        self.writes.append(('create', spec['name']))
        self.files[ident] = {'id': ident, **spec}
        return ident


class HandEditTests(unittest.TestCase):
    def sync(self, in_cascade, *, by='colleague', recorded=OLD, force=False, publish='none'):
        """Sync a.html (edited) and b.html (new) over what `by` left in Cascade."""
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp, 'site')
            site.mkdir()
            (site / 'a.html').write_bytes(NEW)
            (site / 'b.html').write_bytes(NEW)
            cx = FakeCascade({'a': {'id': 'a', 'text': in_cascade.decode(), 'lastModifiedBy': by}})
            with mock.patch.object(cs, 'CACHE_DIR', Path(tmp, 'cache')), redirect_stdout(io.StringIO()) as out:
                man = cs.Manifest(cx, '', store='local')
                man.data['meta'] = {'encoding': 'int8', 'api_user': 'me'}
                man.files['a.html'] = {'id': 'a', 'sha256': recorded and cs.sha256(recorded)}
                digest = cs.sha256(NEW)
                plan = {'create_folders': [], 'create': [('b.html', digest)], 'edit': [('a.html', digest)],
                        'republish': [], 'delete': [], 'collisions': [], 'refused': []}
                code = cs.do_sync(cx, man, site, '', plan, publish, None, force)
            return code, cx, out.getvalue()

    def test_colleagues_publish_is_not_a_hand_edit(self):
        code, cx, _ = self.sync(OLD)
        self.assertEqual(code, 0)
        self.assertEqual(cs.asset_bytes(cx.files['a']), NEW)

    def test_hand_edit_stops_before_any_write(self):
        for by in ('colleague', 'me'):
            with self.subTest(by=by):
                code, cx, out = self.sync(HAND, by=by)
                self.assertEqual((code, cx.writes), (1, []))
                self.assertIn('a.html was edited by hand', out)
                self.assertIn(by, out)

    def test_force_overwrites_a_hand_edit(self):
        code, cx, _ = self.sync(HAND, force=True)
        self.assertEqual(code, 0)
        self.assertEqual(cs.asset_bytes(cx.files['a']), NEW)

    def test_record_is_shared_before_publishing(self):
        with mock.patch.object(cs.Manifest, 'save', autospec=True) as save:
            def publish(kind, ident):
                self.assertTrue(save.call_args.kwargs.get('force_remote'))
                raise KeyboardInterrupt
            with mock.patch.object(FakeCascade, 'publish', side_effect=publish, create=True):
                with self.assertRaises(KeyboardInterrupt):
                    self.sync(OLD, publish='changed')

    def test_interrupted_run_and_adopted_file_can_be_synced(self):
        self.assertEqual(self.sync(NEW)[0], 0)
        self.assertEqual(self.sync(HAND, recorded=None)[0], 0)


if __name__ == '__main__':
    unittest.main()
