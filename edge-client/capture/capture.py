"""Audience capture for one cycle (Module M1, UC-11, FR-4.1, 4.6, 4.7, 4.9, 4.15).

At the end of every playlist cycle:
    1. open the camera, take 5 frames 1 second apart (no continuous video)
    2. for each frame: detect people -> classify (M2) -> find families (M2)
       -> count -> delete the frame
    3. take the median of each count across the frames
    4. return one Counts dict (docs/contracts.md section 2)

If the camera fails, the last counts are reused for up to
`camera_fallback_cycles` cycles, then zero counts are used (FR-4.9, UC-11 2a).

Until M2 is ready, every person is counted as ADULT and no family groups are
found. M2 plugs in through the `classify` and `find_families` arguments.
"""
from __future__ import annotations

import logging
import statistics
import time
from datetime import datetime, timezone
from typing import Callable

log = logging.getLogger(__name__)

COUNT_KEYS = ("child", "teen", "adult", "family_groups", "people_in_families")


# --------------------------------------------------------------------- camera
class OpenCVCamera:
    """Webcam opened only while a snapshot is taken, then released.

    Opening per snapshot avoids stale frames from OpenCV's buffer and keeps the
    camera off between cycles.
    """

    def __init__(self, index: int = 0, warmup_frames: int = 3):
        self.index = index
        self.warmup_frames = warmup_frames  # first frames of many webcams are dark
        self._cap = None

    def open(self) -> bool:
        import cv2

        self._cap = cv2.VideoCapture(self.index)
        if not self._cap.isOpened():
            return False
        for _ in range(self.warmup_frames):
            self._cap.read()
        return True

    def read(self):
        """Return one BGR frame, or None if the camera gave nothing."""
        if self._cap is None:
            return None
        ok, frame = self._cap.read()
        return frame if ok else None

    def release(self) -> None:
        if self._cap is not None:
            self._cap.release()
            self._cap = None


# -------------------------------------------------------- M2 placeholders
def classify_all_adult(frame, persons: list[dict]) -> None:
    """Placeholder until M2: every person is an ADULT (docs/contracts.md)."""
    for p in persons:
        p["group"] = "ADULT"


def no_families(persons: list[dict]) -> tuple[int, int]:
    """Placeholder until M2: returns (family_groups, people_in_families)."""
    return 0, 0


# ------------------------------------------------------------------ counting
def frame_counts(persons: list[dict], family_groups: int, people_in_families: int) -> dict:
    """Counts for one frame."""
    groups = [p["group"] for p in persons]
    return {
        "child": groups.count("CHILD"),
        "teen": groups.count("TEEN"),
        "adult": groups.count("ADULT"),
        "family_groups": family_groups,
        "people_in_families": people_in_families,
    }


def median_counts(per_frame: list[dict]) -> dict:
    """Median of each count across the frames, with the FR-4.6 rules applied.

    With 5 frames the median is always one of the real values. If fewer frames
    were read, median_low keeps the result a whole number.
    """
    result = {k: int(statistics.median_low([f[k] for f in per_frame])) for k in COUNT_KEYS}
    total = result["child"] + result["teen"] + result["adult"]  # a sum, not a median
    if result["family_groups"] == 0:
        result["people_in_families"] = 0
    result["people_in_families"] = min(result["people_in_families"], total)
    return {"total": total, **result}


def zero_counts() -> dict:
    return {"total": 0, **{k: 0 for k in COUNT_KEYS}}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# --------------------------------------------------------------- one cycle
class AudienceCapture:
    """Takes the snapshot for each cycle and keeps the camera-failure state."""

    def __init__(
        self,
        camera,
        detector,
        frames: int = 5,
        interval_s: float = 1.0,
        fallback_cycles: int = 2,
        classify: Callable = classify_all_adult,
        find_families: Callable = no_families,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self.camera = camera
        self.detector = detector
        self.frames = frames
        self.interval_s = interval_s
        self.fallback_cycles = fallback_cycles
        self.classify = classify
        self.find_families = find_families
        self.sleep = sleep

        self.last_counts: dict | None = None  # last counts from a working camera
        self.failed_cycles = 0  # cycles in a row with no usable frame

    def snapshot(self, on_frame: Callable | None = None) -> dict:
        """Run one capture and return the Counts dict for this cycle.

        on_frame(frame, persons) is optional and only for the debug window.
        """
        per_frame = self._capture_frames(on_frame)

        if not per_frame:  # UC-11 alternative 2a: camera unavailable
            return self._camera_failed()

        self.failed_cycles = 0
        counts = median_counts(per_frame)
        self.last_counts = counts
        return {"captured_at": utc_now_iso(), **counts, "camera_ok": True}

    # ------------------------------------------------------------ helpers
    def _capture_frames(self, on_frame) -> list[dict]:
        per_frame = []
        if not self.camera.open():
            self.camera.release()
            return per_frame
        try:
            for i in range(self.frames):
                if i > 0:
                    self.sleep(self.interval_s)  # 1 second apart (FR-4.1)
                frame = self.camera.read()
                if frame is None:
                    continue
                persons = self.detector.detect(frame)
                self.classify(frame, persons)
                family_groups, people_in_families = self.find_families(persons)
                per_frame.append(frame_counts(persons, family_groups, people_in_families))
                if on_frame is not None:
                    on_frame(frame, persons)
                # FR-4.15: the frame and the per-person list are not kept
                del frame, persons
        finally:
            self.camera.release()
        return per_frame

    def _camera_failed(self) -> dict:
        self.failed_cycles += 1
        if self.last_counts is not None and self.failed_cycles <= self.fallback_cycles:
            log.error("camera unavailable, reusing last counts (%d/%d)",
                      self.failed_cycles, self.fallback_cycles)
            counts = dict(self.last_counts)
        else:
            log.error("camera unavailable for %d cycles, using zero counts", self.failed_cycles)
            counts = zero_counts()
        # camera_ok False flags the node; M4 logs it and sync (60%) reports it
        return {"captured_at": utc_now_iso(), **counts, "camera_ok": False}
