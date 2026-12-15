"""Playing ads on the display screen (Module M4, UC-14, FR-6.1, FR-6.3).

    VLCPlayer     plays each ad full screen with VLC (the "native video player").
                  Needs the VLC media player installed (64-bit, like Python).
    DryRunPlayer  no video: prints the ad and waits its duration (or faster).
                  For testing and for running without a screen.

Both return a PlayResult with the real start and end time, which main.py writes
to SQLite (FR-6.3). A missing or broken file is not played: the result says
why, and main.py logs it and goes on with the next ad (UC-14 alternative 2a).
"""
from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

# Called with time.time() at the moment the ad really starts (main.py logs the start then).
OnStart = Callable[[float], None] | None


@dataclass
class PlayResult:
    ok: bool
    started_at: float = 0.0  # time.time() when the ad started
    ended_at: float = 0.0
    completed: bool = False  # False if it stopped early or failed
    error: str | None = None


def check_file(path: Path) -> str | None:
    """Reason the file cannot be played, or None if it looks fine."""
    if not path.exists():
        return f"file not found: {path}"
    if path.stat().st_size == 0:
        return f"empty file: {path}"
    return None


class DryRunPlayer:
    """Pretends to play: prints the ad and waits duration x speed seconds."""

    def __init__(self, speed: float = 1.0, quiet: bool = False):
        self.speed = speed  # 1 = real time, 0.1 = ten times faster, 0 = no waiting (tests)
        self.quiet = quiet

    def play(self, path: Path, duration_s: float, title: str = "", on_start: OnStart = None) -> PlayResult:
        problem = check_file(path)
        if problem:
            return PlayResult(ok=False, error=problem)
        started = time.time()
        if on_start:
            on_start(started)
        if not self.quiet:
            print(f"    > playing {title or path.name} ({duration_s:.0f} s)", flush=True)
        time.sleep(max(0.0, duration_s * self.speed))
        return PlayResult(ok=True, started_at=started, ended_at=time.time(), completed=True)

    def close(self) -> None:
        pass


class VLCPlayer:
    """Full-screen playback with VLC. One window is reused for every ad."""

    START_TIMEOUT_S = 5  # a file that does not start in 5 s is treated as broken

    def __init__(self, fullscreen: bool = True, extra_args: list[str] | None = None):
        import vlc  # python-vlc; needs the VLC app installed

        self.vlc = vlc
        self.instance = vlc.Instance(["--no-video-title-show", "--quiet"] + (extra_args or []))
        if self.instance is None:
            raise RuntimeError("VLC could not start. Is the VLC media player (64-bit) installed?")
        self.player = self.instance.media_player_new()
        self.fullscreen = fullscreen
        self._media = None

    def play(self, path: Path, duration_s: float, title: str = "", on_start: OnStart = None) -> PlayResult:
        problem = check_file(path)
        if problem:
            return PlayResult(ok=False, error=problem)

        State = self.vlc.State
        # Stop the previous ad first: giving VLC a new file while the old one is still
        # shutting down can crash libvlc on Windows. Keep a reference to the media so
        # Python does not free it while VLC still uses it.
        self.player.stop()
        media = self.instance.media_new(str(path))
        self.player.set_media(media)
        self._media = media
        if self.player.play() == -1:
            return PlayResult(ok=False, error=f"VLC refused to play {path.name}")
        self.player.set_fullscreen(self.fullscreen)

        # wait until it really plays (or fails)
        waited = time.time()
        while self.player.get_state() not in (State.Playing, State.Ended, State.Error):
            if time.time() - waited > self.START_TIMEOUT_S:
                self.player.stop()
                return PlayResult(ok=False, error=f"did not start within {self.START_TIMEOUT_S} s: {path.name}")
            time.sleep(0.05)
        if self.player.get_state() == State.Error:
            self.player.stop()
            return PlayResult(ok=False, error=f"VLC could not decode {path.name} (corrupt file?)")

        started = time.time()
        if on_start:
            on_start(started)
        # play to the end; stop anyway a little after the expected length
        limit = started + duration_s + 5
        while self.player.get_state() not in (State.Ended, State.Error, State.Stopped):
            if time.time() > limit:
                break
            time.sleep(0.1)
        state = self.player.get_state()
        ended = time.time()
        # A broken file often "ends" at once instead of reporting an error:
        # ended within a second and VLC could not tell its length -> treat as corrupt
        if state == State.Ended and ended - started < 1.0 and self.player.get_length() <= 0:
            return PlayResult(ok=False, started_at=started, ended_at=ended,
                              error=f"VLC could not decode {path.name} (corrupt file?)")
        if state == State.Error:
            self.player.stop()
            return PlayResult(ok=False, started_at=started, ended_at=ended, error=f"VLC error while playing {path.name}")
        completed = state == State.Ended
        if not completed:
            self.player.stop()
        return PlayResult(ok=True, started_at=started, ended_at=ended, completed=completed)

    def close(self) -> None:
        self.player.stop()
        self.player.release()
        self._media = None
        self.instance.release()


def check(windowed: bool = True) -> int:
    """python -m player.player : plays two demo ads in a row and one broken file."""
    from pathlib import Path as _P

    edge = _P(__file__).resolve().parents[1]
    files = [edge / "ads_cache/toyland.mp4", edge / "ads_cache/easy_loans.mp4"]
    missing = [f for f in files if check_file(f)]
    if missing:
        print("Demo videos not found in ads_cache:", *missing)
        return 1
    p = VLCPlayer(fullscreen=not windowed)
    try:
        for f in files:
            print(f"Playing {f.name} ...", flush=True)
            r = p.play(f, 15)
            print(f"  ok={r.ok} completed={r.completed} seconds={r.ended_at - r.started_at:.1f}", flush=True)
        broken = edge / "ads_cache/_broken_check.mp4"
        broken.write_bytes(b"this is not a video")
        try:
            r = p.play(broken, 15)
            print(f"Broken file: ok={r.ok} error={r.error}")
        finally:
            broken.unlink()
    finally:
        p.close()
    print("VLC CHECK DONE")
    return 0


if __name__ == "__main__":
    import sys

    sys.exit(check(windowed="--fullscreen" not in sys.argv))
