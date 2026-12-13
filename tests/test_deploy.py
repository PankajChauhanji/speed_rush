"""Production start-up: the real gunicorn command, with Render's --preload.

Regression for "bots / cars never move on Render": with --preload the race
ticker lived in the gunicorn master, not in the worker serving players.

Run: python -m unittest tests.test_deploy
"""
import json
import os
import socket
import subprocess
import sys
import time
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

try:
    import gunicorn  # noqa: F401
    HAVE_GUNICORN = True
except ImportError:
    HAVE_GUNICORN = False


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def get_json(url):
    with urllib.request.urlopen(url, timeout=5) as r:
        return json.load(r)


class WsgiEntryTest(unittest.TestCase):
    def test_wsgi_module_imports_nothing(self):
        code = "import sys, wsgi; bad=[m for m in ('app','flask','eventlet','game') if m in sys.modules]; print(bad)"
        out = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, check=True)
        self.assertEqual(out.stdout.strip(), "[]")


@unittest.skipUnless(HAVE_GUNICORN, "gunicorn not installed")
class GunicornPreloadTest(unittest.TestCase):
    def _boot(self, cmd_args, target):
        port = free_port()
        env = dict(os.environ, GUNICORN_CMD_ARGS=cmd_args)
        proc = subprocess.Popen(
            [sys.executable, "-m", "gunicorn", "--worker-class", "eventlet", "-w", "1",
             "--bind", f"127.0.0.1:{port}", target],
            cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        self.addCleanup(proc.wait, 10)
        self.addCleanup(proc.terminate)
        base = f"http://127.0.0.1:{port}"
        for _ in range(100):
            try:
                get_json(base + "/healthz")
                return proc, base
            except Exception:
                time.sleep(0.1)
        self.fail("gunicorn did not start")

    def _assert_loops_in_worker(self, base):
        first = get_json(base + "/healthz")   # first request starts the loops in this process
        time.sleep(1.5)
        h = get_json(base + "/healthz")
        self.assertEqual(h["loops_pid"], h["pid"], "loops must run in the serving worker")
        self.assertLess(h["ticker_age_s"], 1.0, "race ticker is not running")
        self.assertEqual(first["pid"], h["pid"])

    def test_render_preload_with_wsgi_entry(self):
        _, base = self._boot("--preload --access-logfile -", "wsgi:app")
        self._assert_loops_in_worker(base)

    def test_render_preload_with_app_entry_still_works(self):
        _, base = self._boot("--preload --access-logfile -", "app:app")
        self._assert_loops_in_worker(base)


class ProcessLocalLoopsTest(unittest.TestCase):
    def test_lock_and_loops_follow_the_process(self):
        from game.manager import _ProcessLocalRLock
        from sockets import director
        lock = _ProcessLocalRLock()
        with lock:
            first = lock._lock
        lock._pid = -1                       # as if we were in a forked child now
        with lock:
            self.assertIsNot(lock._lock, first)
        self.assertIn("ticker_age_s", director.loop_status())


if __name__ == "__main__":
    unittest.main()
