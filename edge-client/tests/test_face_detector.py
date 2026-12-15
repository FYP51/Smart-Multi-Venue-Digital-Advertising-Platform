import numpy as np
import pytest

from classify.face_detector import (
    DEFAULT_MODEL_PATH, FaceFinder, best_detection, clamp_box, expand_box, face_crop,
    head_region, to_frame_box,
)

FRAME = np.zeros((480, 640, 3), dtype=np.uint8)


class TestBoxes:
    def test_head_region_is_the_top_of_the_person_box_a_bit_wider(self):
        # person 200 px wide, 400 px tall
        assert head_region([100, 50, 300, 450], 640, 480) == [80, 50, 320, 290]

    def test_head_region_stays_inside_the_frame(self):
        region = head_region([0, 0, 640, 480], 640, 480)
        assert region[0] == 0 and region[2] == 640 and region[1] == 0

    def test_clamp_box(self):
        assert clamp_box([-5, -1, 700, 500], 640, 480) == [0, 0, 640, 480]

    def test_best_detection_takes_highest_score(self):
        dets = [(0, 0, 10, 10, 0.6), (5, 5, 20, 20, 0.9), (1, 1, 5, 5, 0.7)]
        assert best_detection(dets) == (5, 5, 20, 20, 0.9)
        assert best_detection([]) is None

    def test_detection_is_moved_back_to_frame_coordinates(self):
        region = [80, 50, 320, 290]
        assert to_frame_box((10, 20, 60, 60, 0.9), region, 640, 480) == [90, 70, 150, 130]

    def test_expand_box_adds_margin_on_every_side(self):
        assert expand_box([100, 100, 200, 200], 0.25, 640, 480) == [75, 75, 225, 225]

    def test_expand_box_stays_inside_the_frame(self):
        assert expand_box([0, 0, 100, 100], 0.5, 640, 480) == [0, 0, 150, 150]


class TestFinder:
    def test_face_found_inside_head_region(self):
        seen = []

        def fake(image):
            seen.append(image.shape)
            return [(10, 20, 60, 60, 0.9)]

        finder = FaceFinder(detect_fn=fake)
        assert finder.find(FRAME, [100, 50, 300, 450]) == [90, 70, 150, 130]
        assert seen == [(240, 240, 3)]  # only the head region is searched

    def test_no_face_gives_none(self):
        finder = FaceFinder(detect_fn=lambda image: [])
        assert finder.find(FRAME, [100, 50, 300, 450]) is None

    def test_tiny_person_box_is_skipped(self):
        calls = []
        finder = FaceFinder(detect_fn=lambda image: calls.append(1) or [])
        assert finder.find(FRAME, [100, 100, 105, 108]) is None
        assert calls == []

    def test_add_faces_fills_the_contract_field(self):
        answers = iter([[(10, 20, 60, 60, 0.9)], []])  # first person has a face, second does not
        finder = FaceFinder(detect_fn=lambda image: next(answers))
        persons = [
            {"box": [100, 50, 300, 450], "confidence": 0.9, "face": None, "group": None},
            {"box": [400, 50, 600, 450], "confidence": 0.8, "face": None, "group": None},
        ]
        assert finder.add_faces(FRAME, persons) == 1
        assert persons[0]["face"] == [90, 70, 150, 130]
        assert persons[1]["face"] is None
        assert all(p["group"] is None for p in persons)  # the age group is Day 5's job

    def test_face_crop_includes_margin_and_is_a_copy(self):
        frame = FRAME.copy()
        c = face_crop(frame, [100, 100, 200, 200], margin=0.25)
        assert c.shape == (150, 150, 3)
        c[:] = 255
        assert frame.max() == 0  # changing the crop does not change the frame


def test_missing_model_gives_a_clear_message(tmp_path):
    with pytest.raises(FileNotFoundError, match="--download"):
        FaceFinder(model_path=tmp_path / "nope.tflite")


@pytest.mark.skipif(not DEFAULT_MODEL_PATH.exists(), reason="face model not downloaded yet")
def test_real_mediapipe_finds_a_face():
    """Draws nothing and needs no camera: a photo of a person from Ultralytics' examples."""
    import os
    import cv2
    import ultralytics

    photo = os.path.join(os.path.dirname(ultralytics.__file__), "assets", "zidane.jpg")
    frame = cv2.imread(photo)
    with FaceFinder() as finder:
        # Zidane: person box from YOLOv8 on this photo
        face = finder.find(frame, [748, 41, 1143, 713])
    assert face is not None
    x1, y1, x2, y2 = face
    assert 748 <= x1 < x2 <= 1143 and 41 <= y1 < y2 <= 713
