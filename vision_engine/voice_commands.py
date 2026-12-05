"""Optional offline voice commands using the recogniser built into Windows.

A fixed grammar is used instead of free dictation: it is faster, works offline and cannot
produce a command that is not listed here. Audio is handled by Windows and is never stored.
"""
from __future__ import annotations

import queue
import subprocess
import sys
import threading

SHAPES = ("cube", "sphere", "pyramid", "torus", "cylinder", "cone")
COLOURS = ("red", "orange", "yellow", "green", "blue", "purple", "white", "grey")

PHRASES: dict[str, tuple[str, str]] = {
    "undo": ("undo", ""),
    "redo": ("redo", ""),
    "reset scene": ("reset", ""),
    "next scene": ("next_scene", ""),
    "delete object": ("delete", ""),
    "duplicate object": ("duplicate", ""),
    "reset camera": ("reset_camera", ""),
    "open menu": ("menu", "open"),
    "close menu": ("menu", "close"),
    "start recording": ("record", "start"),
    "stop recording": ("record", "stop"),
    "play recording": ("record", "play"),
    "take screenshot": ("screenshot", ""),
    "show help": ("help", ""),
}
PHRASES.update({f"add {s}": ("add", s) for s in SHAPES})
PHRASES.update({f"make it {c}": ("colour", c) for c in COLOURS})

_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$r = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$r.SetInputToDefaultAudioDevice()
$c = New-Object System.Speech.Recognition.Choices
@(__PHRASES__) | ForEach-Object { $c.Add([string[]]@($_)) }
$b = New-Object System.Speech.Recognition.GrammarBuilder
$b.Culture = $r.RecognizerInfo.Culture
$b.Append($c)
$g = New-Object System.Speech.Recognition.Grammar -ArgumentList $b
$r.LoadGrammar($g)
[Console]::Out.WriteLine('READY'); [Console]::Out.Flush()
while ($true) {
  $x = $r.Recognize([TimeSpan]::FromSeconds(2))
  if ($x -and $x.Confidence -ge 0.75) { [Console]::Out.WriteLine($x.Text); [Console]::Out.Flush() }
}
"""


def parse_phrase(text: str) -> tuple[str, str] | None:
    return PHRASES.get(" ".join(text.lower().split()))


class VoiceListener:
    def __init__(self) -> None:
        self.status = "off"
        self.commands: queue.Queue[tuple[str, str, str]] = queue.Queue()
        self._proc: subprocess.Popen | None = None

    @property
    def running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self) -> None:
        if self.running:
            return
        if sys.platform != "win32":
            self.status = "voice needs Windows"
            return
        phrases = ",".join(f"'{p}'" for p in PHRASES)
        try:
            self._proc = subprocess.Popen(
                ["powershell.exe", "-NoProfile", "-Command", _SCRIPT.replace("__PHRASES__", phrases)],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, text=True,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
        except OSError as exc:
            self.status = f"voice unavailable: {exc}"
            return
        self.status = "starting"
        threading.Thread(target=self._read, args=(self._proc,), daemon=True).start()

    def _read(self, proc: subprocess.Popen) -> None:
        for line in proc.stdout:
            text = line.strip()
            if text == "READY":
                self.status = "listening"
            elif (cmd := parse_phrase(text)) is not None:
                self.commands.put((*cmd, text))
        if proc is self._proc:
            err = (proc.stderr.read() or "").strip().splitlines()
            self.status = "voice unavailable: " + err[0][:80] if err else "off"

    def stop(self) -> None:
        proc, self._proc = self._proc, None
        if proc and proc.poll() is None:
            proc.terminate()
        self.status = "off"
