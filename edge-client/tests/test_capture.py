"""Tests for audience capture (M1). Run from edge-client/:  pytest -v tests/test_capture.py

A fake camera and a fake detector stand in for the webcam and YOLO, so these
tests run anywhere, without a camera or the model.
"""
import logging

import pytest

from capture.capture import (
    AudienceCapture, classify_all_adult, frame_counts, median_counts, no_families,
)
from capture.detector import FULL_FRAME_ZONE, in_zone, make_persons


# ------------------------------------------------------------------ fakes
class FakeCamera:
    """frames: list of objects to return from read(); None means a failed read."""

    def __init__(self, frames, opens=True):
        self.frames = list(frames)
        self.opens = opens
        self.open_calls = 0
        self.released = 0

    def open(self):
        self.open_calls += 1
        self._queue = list(self.frames)
        return self.opens

    def read(self):
        return self._queue.pop(0) if self._queue else None

    def release(self):
        self.released += 1


class FakeDetector:
    """Each 'frame' is just the number of people in it."""

    def detect(self, frame):
        return [{"box": [0, 0, 10, 10], "confidence": 0.9, "face": None, "group": None}
                for _ in range(frame)]


def capture(frames, **kw):
    sleeps = []
    cam = FakeCamera(frames, opens=kw.pop("opens", True))
    ac = AudienceCapture(cam, FakeDetector(), sleep=sleeps.append, **kw)
    return ac, cam, sleeps


def counts_only(c):
    return {k: c[k] for k in ("total", "child", "teen", "adult", "family_groups", "people_in_families")}


# ================================================= FR-4.2 viewing zone
class TestZone:
    def test_centre_inside_zone_is_kept(self):
        zone = {"x": 0.25, "y": 0.0, "w": 0.5, "h": 1.0}  # middle half of a 640x480 frame
        assert in_zone([300, 100, 340, 300], zone, 640, 480)

    def test_centre_outside_zone_is_dropped(self):
        zone = {"x": 0.25, "y": 0.0, "w": 0.5, "h": 1.0}
        assert not in_zone([10, 100, 60, 300], zone, 640, 480)

    def test_box_partly_outside_counts_by_its_centre(self):
        zone = {"x": 0.5, "y": 0.0, "w": 0.5, "h": 1.0}
        assert in_zone([300, 0, 400, 100], zone, 640, 480)   # centre x = 350 -> 0.547
        assert not in_zone([200, 0, 300, 100], zone, 640, 480)  # centre x = 250 -> 0.39

    def test_full_frame_zone_keeps_everything(self):
        assert in_zone([0, 0, 1, 1], FULL_FRAME_ZONE, 640, 480)
        assert in_zone([639, 479, 640, 480], FULL_FRAME_ZONE, 640, 480)

    def test_make_persons_uses_contract_format(self):
        persons = make_persons([[10.4, 20.6, 110.0, 220.0]], [0.91234], FULL_FRAME_ZONE, 640, 480)
        assert persons == [{"box": [10, 21, 110, 220], "confidence": 0.912, "face": None, "group": None}]

    def test_make_persons_filters_by_zone(self):
        zone = {"x": 0.0, "y": 0.0, "w": 0.5, "h": 1.0}
        boxes = [[10, 10, 50, 50], [500, 10, 600, 50]]
        assert len(make_persons(boxes, [0.9, 0.9], zone, 640, 480)) == 1


# ===================================== FR-4.6 median and counting rules
class TestMedian:
    def test_median_of_five_frames(self):
        frames = [frame_counts([{"group": "ADULT"}] * n, 0, 0) for n in (2, 3, 3, 9, 1)]
        assert median_counts(frames)["adult"] == 3  # 1,2,3,3,9 -> 3 (a spike of 9 is ignored)

    def test_total_is_sum_not_median(self):
        frames = [
            {"child": 2, "teen": 0, "adult": 1, "family_groups": 0, "people_in_families": 0},
            {"child": 2, "teen": 1, "adult": 1, "family_groups": 0, "people_in_families": 0},
            {"child": 2, "teen": 1, "adult": 2, "family_groups": 0, "people_in_families": 0},
            {"child": 3, "teen": 1, "adult": 2, "family_groups": 0, "people_in_families": 0},
            {"child": 1, "teen": 0, "adult": 2, "family_groups": 0, "people_in_families": 0},
        ]
        c = median_counts(frames)
        assert (c["child"], c["teen"], c["adult"]) == (2, 1, 2)
        assert c["total"] == 5

    def test_people_in_families_zero_when_no_family(self):
        frames = [{"child": 1, "teen": 0, "adult": 2, "family_groups": g, "people_in_families": p}
                  for g, p in ((0, 3), (0, 3), (0, 3), (1, 3), (1, 3))]
        c = median_counts(frames)
        assert c["family_groups"] == 0 and c["people_in_families"] == 0

    def test_people_in_families_never_above_total(self):
        frames = [{"child": 1, "teen": 0, "adult": 1, "family_groups": 1, "people_in_families": 4}] * 5
        c = median_counts(frames)
        assert c["people_in_families"] == c["total"] == 2

    def test_fewer_frames_still_gives_whole_numbers(self):
        frames = [frame_counts([{"group": "ADULT"}] * n, 0, 0) for n in (2, 3)]
        assert median_counts(frames)["adult"] == 2

    def test_frame_counts_counts_each_group(self):
        persons = [{"group": "CHILD"}, {"group": "CHILD"}, {"group": "TEEN"}, {"group": "ADULT"}]
        assert frame_counts(persons, 1, 3) == {
            "child": 2, "teen": 1, "adult": 1, "family_groups": 1, "people_in_families": 3}

    def test_placeholders_until_m2(self):
        persons = [{"group": None}, {"group": None}]
        classify_all_adult(None, persons)
        assert [p["group"] for p in persons] == ["ADULT", "ADULT"]
        assert no_families(persons) == (0, 0)


# ================================================ FR-4.1 / 4.7 one cycle
class TestSnapshot:
    def test_takes_five_frames_one_second_apart(self):
        ac, cam, sleeps = capture([1, 1, 1, 1, 1])
        ac.snapshot()
        assert sleeps == [1.0, 1.0, 1.0, 1.0]  # 4 gaps between 5 frames
        assert cam.open_calls == 1 and cam.released == 1

    def test_output_has_exactly_the_contract_fields(self):
        ac, _, _ = capture([2, 3, 3, 3, 4])
        c = ac.snapshot()
        assert set(c) == {"captured_at", "total", "child", "teen", "adult",
                          "family_groups", "people_in_families", "camera_ok"}
        assert counts_only(c) == {"total": 3, "child": 0, "teen": 0, "adult": 3,
                                  "family_groups": 0, "people_in_families": 0}
        assert c["camera_ok"] is True
        assert c["captured_at"].endswith("Z")

    def test_no_person_gives_zero_counts(self):
        # UC-11 alternative 3a
        ac, _, _ = capture([0, 0, 0, 0, 0])
        c = ac.snapshot()
        assert c["total"] == 0 and c["camera_ok"] is True

    def test_output_has_no_boxes_or_images(self):
        # FR-4.7 / FR-4.15: counts only, nothing per person
        ac, _, _ = capture([2, 2, 2, 2, 2])
        c = ac.snapshot()
        assert all(isinstance(v, (int, bool, str)) for v in c.values())

    def test_one_bad_frame_uses_the_other_four(self):
        ac, _, _ = capture([2, None, 2, 2, 2])
        c = ac.snapshot()
        assert c["adult"] == 2 and c["camera_ok"] is True

    def test_m2_hooks_are_used(self):
        def classify(frame, persons):
            for i, p in enumerate(persons):
                p["group"] = "CHILD" if i == 0 else "ADULT"

        def families(persons):
            return 1, len(persons)

        ac, _, _ = capture([3, 3, 3, 3, 3], classify=classify, find_families=families)
        c = ac.snapshot()
        assert counts_only(c) == {"total": 3, "child": 1, "teen": 0, "adult": 2,
                                  "family_groups": 1, "people_in_families": 3}

    def test_camera_is_released_even_if_detection_crashes(self):
        class BrokenDetector:
            def detect(self, frame):
                raise RuntimeError("model error")

        cam = FakeCamera([1, 1, 1, 1, 1])
        ac = AudienceCapture(cam, BrokenDetector(), sleep=lambda s: None)
        with pytest.raises(RuntimeError):
            ac.snapshot()
        assert cam.released == 1


# ====================================== FR-4.9 camera unavailable (2a)
class TestCameraFailure:
    def test_reuses_last_counts_for_two_cycles_then_zero(self, caplog):
        cam = FakeCamera([3, 3, 3, 3, 3])
        ac = AudienceCapture(cam, FakeDetector(), fallback_cycles=2, sleep=lambda s: None)
        good = ac.snapshot()
        assert good["adult"] == 3

        cam.opens = False  # camera unplugged
        with caplog.at_level(logging.ERROR):
            first, second, third = ac.snapshot(), ac.snapshot(), ac.snapshot()

        assert counts_only(first) == counts_only(good) and first["camera_ok"] is False
        assert counts_only(second) == counts_only(good) and second["camera_ok"] is False
        assert third["total"] == 0 and third["camera_ok"] is False
        assert "camera unavailable" in caplog.text

    def test_fallback_cycles_is_configurable(self):
        cam = FakeCamera([3, 3, 3, 3, 3])
        ac = AudienceCapture(cam, FakeDetector(), fallback_cycles=1, sleep=lambda s: None)
        ac.snapshot()
        cam.opens = False
        assert ac.snapshot()["total"] == 3
        assert ac.snapshot()["total"] == 0

    def test_camera_failing_on_first_cycle_gives_zero(self):
        ac, _, _ = capture([], opens=False)
        c = ac.snapshot()
        assert c["total"] == 0 and c["camera_ok"] is False

    def test_camera_opens_but_every_read_fails(self):
        ac, _, _ = capture([None, None, None, None, None])
        c = ac.snapshot()
        assert c["total"] == 0 and c["camera_ok"] is False

    def test_counter_resets_when_camera_comes_back(self):
        cam = FakeCamera([3, 3, 3, 3, 3])
        ac = AudienceCapture(cam, FakeDetector(), fallback_cycles=2, sleep=lambda s: None)
        ac.snapshot()
        cam.opens = False
        ac.snapshot()
        cam.opens = True
        assert ac.snapshot()["camera_ok"] is True
        assert ac.failed_cycles == 0
