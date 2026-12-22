import contextlib
import io
from pathlib import Path
import sys
import unittest
from unittest import mock
import urllib.error

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import cascade_sync


def http_error(code, body):
    return urllib.error.HTTPError('https://example.test', code, 'error', {}, io.BytesIO(body))


class ReachabilityTests(unittest.TestCase):
    def reason(self, **kw):
        with mock.patch('urllib.request.urlopen', **kw) as opened:
            result = cascade_sync.unreachable_reason()
        # A plain URL, not a Request: nothing that could carry the API key.
        self.assertIsInstance(opened.call_args.args[0], str)
        return result

    def test_cascade_json_is_reachable(self):
        body = b'{"success":false,"message":"No bean specified"}'
        response = mock.MagicMock(status=200)
        response.__enter__.return_value.read.return_value = body
        self.assertIsNone(self.reason(return_value=response))
        self.assertIsNone(self.reason(side_effect=http_error(401, body)))

    def test_other_hosts_and_network_errors_are_not(self):
        self.assertIn('404', self.reason(side_effect=http_error(404, b'<html>Not Found</html>')))
        self.assertIn('refused', self.reason(side_effect=urllib.error.URLError('refused')))

    def test_key_is_not_loaded_when_unreachable(self):
        with mock.patch.object(cascade_sync, 'unreachable_reason', return_value='HTTP 404'), \
                mock.patch.object(cascade_sync, 'load_key') as load_key, \
                mock.patch.object(sys, 'argv', ['cascade_sync.py', 'plan']), \
                contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(cascade_sync.main(), cascade_sync.EXIT_UNREACHABLE)
        load_key.assert_not_called()


if __name__ == '__main__':
    unittest.main()
