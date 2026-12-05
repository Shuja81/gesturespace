"""Localhost UDP transport. See documentation/architecture/PROTOCOL.md."""
from __future__ import annotations

import json
import random
import socket
import time

PROTOCOL_VERSION = 1
HOST = "127.0.0.1"
INPUT_PORT = 50555  # vision -> graphics
CONTROL_PORT = 50556  # graphics -> vision


class Sender:
    """Adds version, session, sequence number and timestamp to each message.

    ``session`` is random per run, so the receiver can tell a restarted sender
    (sequence back at zero) from out-of-order packets.
    """

    def __init__(self, host: str = HOST, port: int = INPUT_PORT):
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._addr = (host, port)
        self._seq = 0
        self._session = random.randrange(1, 2**31)
        self.errors = 0

    def encode(self, payload: dict, kind: str = "input") -> bytes:
        self._seq += 1
        message = {
            "v": PROTOCOL_VERSION,
            "type": kind,
            "session": self._session,
            "seq": self._seq,
            "timestamp_ms": int(time.time() * 1000),
            **payload,
        }
        return json.dumps(message, separators=(",", ":"), allow_nan=False).encode("utf-8")

    def send(self, payload: dict, kind: str = "input") -> bool:
        try:
            self._sock.sendto(self.encode(payload, kind), self._addr)
            return True
        except (OSError, ValueError):
            self.errors += 1
            return False

    def command(self, name: str, arg: str = "", source: str = "voice") -> bool:
        return self.send({"command": name, "arg": arg, "source": source}, "command")

    def close(self) -> None:
        self._sock.close()


class ControlReceiver:
    """Non-blocking receiver for requests from the graphics app (calibrate, profile, ...)."""

    def __init__(self, host: str = HOST, port: int = CONTROL_PORT):
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._sock.bind((host, port))
        self._sock.setblocking(False)

    def poll(self) -> list[dict]:
        out: list[dict] = []
        for _ in range(64):
            try:
                data, _ = self._sock.recvfrom(65535)
            except BlockingIOError:
                break
            except OSError:  # Windows reports a closed peer port here; harmless for UDP
                continue
            try:
                msg = json.loads(data)
            except ValueError:
                continue
            if isinstance(msg, dict) and isinstance(msg.get("control"), str):
                out.append(msg)
        return out

    def close(self) -> None:
        self._sock.close()
