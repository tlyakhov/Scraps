#!/usr/bin/env python3
"""Local & LAN static HTTP server with no-cache headers for Scraps."""
import http.server
import socket
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
HOST = sys.argv[2] if len(sys.argv) > 2 else "0.0.0.0"


def get_lan_ip():
    """Return the primary LAN IPv4 address for display, or None if unavailable."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        # No packets are sent; this asks the OS routing table for the outbound LAN interface.
        sock.connect(("10.255.255.255", 1))
        return sock.getsockname()[0]
    except OSError:
        return None
    finally:
        sock.close()


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


if __name__ == "__main__":
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    with http.server.ThreadingHTTPServer((HOST, PORT), NoCacheHandler) as httpd:
        print(f"Serving Scraps on {HOST}:{PORT}", flush=True)
        print(f"  Local:   http://127.0.0.1:{PORT}/", flush=True)
        if HOST in ("0.0.0.0", ""):
            lan_ip = get_lan_ip()
            if lan_ip and lan_ip != "127.0.0.1":
                print(f"  Network: http://{lan_ip}:{PORT}/", flush=True)
        httpd.serve_forever()
