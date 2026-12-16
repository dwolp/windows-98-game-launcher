"""A small Chrome DevTools Protocol client (headless Edge), standard library only.

    with Browser() as b:
        png, errors = b.capture("http://127.0.0.1:8099/#demo=start", settle=1.0)
"""
import base64
import json
import os
import shutil
import socket
import struct
import subprocess
import tempfile
import time
from pathlib import Path

EDGE = [Path(os.environ.get(v, "")) / "Microsoft/Edge/Application/msedge.exe"
        for v in ("ProgramFiles(x86)", "ProgramFiles")]

# The page is ready when it has booted, its pictures are in and its fonts are loaded.
READY = ("document.body.classList.contains('booted') && document.fonts.status === 'loaded' && "
         "[...document.images].every(i => i.complete)")


class WebSocket:
    def __init__(self, url):
        assert url.startswith("ws://")
        hostport, _, path = url[5:].partition("/")
        host, _, port = hostport.partition(":")
        self.s = socket.create_connection((host, int(port)), timeout=60)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f"GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.s.recv(1)
            if not chunk:
                raise ConnectionError("no WebSocket handshake")
            head += chunk
        if b" 101 " not in head.split(b"\r\n")[0]:
            raise ConnectionError(head.decode(errors="replace"))

    def _read(self, n):
        buf = bytearray()
        while len(buf) < n:
            chunk = self.s.recv(n - len(buf))
            if not chunk:
                raise ConnectionError("WebSocket closed")
            buf += chunk
        return bytes(buf)

    def send(self, text):
        data = text.encode()
        n = len(data)
        head = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else
                                bytes([0x80 | 126]) + struct.pack(">H", n) if n < 65536 else
                                bytes([0x80 | 127]) + struct.pack(">Q", n))
        mask = os.urandom(4)
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def recv(self):
        msg = bytearray()
        while True:
            b0, b1 = self._read(2)
            n = b1 & 0x7F
            if n == 126:
                n = struct.unpack(">H", self._read(2))[0]
            elif n == 127:
                n = struct.unpack(">Q", self._read(8))[0]
            payload = self._read(n)
            op = b0 & 0x0F
            if op == 8:
                raise ConnectionError("WebSocket closed")
            if op in (9, 10):          # ping / pong: nothing to answer for a local browser
                continue
            msg += payload
            if b0 & 0x80:
                return msg.decode()


class Browser:
    def __init__(self, width=1280, height=800):
        self.w, self.h = width, height
        edge = next((e for e in EDGE if e.is_file()), None)
        if not edge:
            raise SystemExit("Microsoft Edge not found")
        self.dir = Path(tempfile.mkdtemp(prefix="desktop98-edge-"))
        self.proc = subprocess.Popen([str(edge), "--headless=new", "--disable-gpu", "--disable-extensions",
                                      "--no-first-run", "--mute-audio", "--autoplay-policy=no-user-gesture-required",
                                      "--remote-debugging-port=0", f"--user-data-dir={self.dir}", "about:blank"],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        port_file = self.dir / "DevToolsActivePort"
        for _ in range(200):
            if port_file.exists() and len(port_file.read_text().split()) >= 2:
                break
            time.sleep(0.05)
        port, path = port_file.read_text().split()[:2]
        self.ws = WebSocket(f"ws://127.0.0.1:{port}{path}")
        self.next_id = 0
        self.events = []

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()

    def close(self):
        try:
            self.call("Browser.close")
        except (OSError, ConnectionError):
            pass
        try:
            self.proc.wait(10)
        except subprocess.TimeoutExpired:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(self.proc.pid)], capture_output=True)
        shutil.rmtree(self.dir, ignore_errors=True)

    def call(self, method, params=None, session=None, timeout=30):
        self.next_id += 1
        mid = self.next_id
        msg = {"id": mid, "method": method, "params": params or {}}
        if session:
            msg["sessionId"] = session
        self.ws.send(json.dumps(msg))
        end = time.time() + timeout
        while time.time() < end:
            m = json.loads(self.ws.recv())
            if m.get("id") == mid:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error'].get('message')}")
                return m.get("result", {})
            self.events.append(m)
        raise TimeoutError(method)

    def evaluate(self, expr, session):
        r = self.call("Runtime.evaluate", {"expression": expr, "returnByValue": True}, session)
        return r.get("result", {}).get("value")

    def capture(self, url, settle=1.0, timeout=30, scale=1):
        """Open url in a fresh, separate profile (no storage shared with other captures), wait until
        the page is ready, let it settle, and return (png bytes or None, page errors)."""
        ctx = self.call("Target.createBrowserContext")["browserContextId"]
        try:
            tid = self.call("Target.createTarget", {"url": "about:blank", "browserContextId": ctx})["targetId"]
            sid = self.call("Target.attachToTarget", {"targetId": tid, "flatten": True})["sessionId"]
            self.call("Emulation.setDeviceMetricsOverride",
                      {"width": self.w, "height": self.h, "deviceScaleFactor": scale, "mobile": False}, sid)
            for d in ("Runtime.enable", "Log.enable", "Page.enable"):
                self.call(d, session=sid)
            self.events.clear()
            self.call("Page.navigate", {"url": url}, sid)
            end, ok = time.time() + timeout, False
            while time.time() < end:
                if self.evaluate(READY, sid):
                    time.sleep(settle)          # the demo's own timers: menus, tabs, dialogs
                    if self.evaluate(READY, sid):
                        ok = True
                        break
                time.sleep(0.1)
            png = base64.b64decode(self.call("Page.captureScreenshot", {"format": "png"}, sid)["data"]) if ok else None
            return png, self._errors(sid)
        finally:
            self.call("Target.disposeBrowserContext", {"browserContextId": ctx})

    def _errors(self, sid):
        out = []
        for m in self.events:
            if m.get("sessionId") != sid:
                continue
            p, meth = m.get("params", {}), m.get("method")
            if meth == "Runtime.exceptionThrown":
                d = p["exceptionDetails"]
                out.append((d.get("exception", {}).get("description") or d.get("text", "")).splitlines()[0])
            elif meth == "Runtime.consoleAPICalled" and p.get("type") == "error":
                out.append(" ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", [])))
            elif meth == "Log.entryAdded" and p["entry"].get("level") == "error" and "favicon" not in p["entry"].get("url", ""):
                out.append(p["entry"].get("text", "") + (" " + p["entry"]["url"] if p["entry"].get("url") else ""))
        return out
