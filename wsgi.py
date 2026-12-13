"""
Production entry point: ``gunicorn --worker-class eventlet -w 1 wsgi:app``.

Safe with ``--preload`` (Render adds it through GUNICORN_CMD_ARGS): this module
imports nothing, so the gunicorn master never loads the game. The real app
(app.py) is imported on the first request INSIDE the worker, after the
eventlet worker has monkey-patched it - exactly like a non-preloaded start.
"""
_real_app = None


def app(environ, start_response):
    global _real_app
    if _real_app is None:
        from app import app as real_app  # first request in the worker
        _real_app = real_app
    return _real_app(environ, start_response)
