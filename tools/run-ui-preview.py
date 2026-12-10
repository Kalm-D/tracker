"""Serve the packaged preview only on this computer, never on the network."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import threading
import webbrowser

CSP = ("default-src 'none'; script-src 'self' 'unsafe-inline' blob:; "
       "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; "
       "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

if __name__ == "__main__":
    site = Path(__file__).resolve().parent / "site"
    if not (site / "index.html").is_file():
        raise SystemExit("Missing site/index.html. Unzip the package first.")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(site))) as server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"Tracker preview: {address}\nKeep this window open. Ctrl+C stops the preview.", flush=True)
        if os.environ.get("TRACKER_PREVIEW_NO_OPEN") != "1":
            threading.Thread(target=webbrowser.open, args=(address,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
