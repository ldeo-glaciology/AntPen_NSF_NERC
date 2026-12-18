"""Preview the built site locally, with caching off so edits show on reload.

    python3 code/flask_site/serve.py [port]     # then open http://localhost:8765
"""

import functools
import http.server
import os
import sys
from pathlib import Path

SITE = Path(os.environ.get("FLASK_SITE_OUT", Path.home() / "Documents/data/FRAM_flask_site"))


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    handler = functools.partial(NoCache, directory=str(SITE))
    print(f"Serving {SITE} at http://localhost:{port}")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
