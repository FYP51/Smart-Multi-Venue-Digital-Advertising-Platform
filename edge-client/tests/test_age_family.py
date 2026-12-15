"""Tests for M2 Day 5: age classifier and family groups. Run from edge-client/:
    pytest -v tests/test_age_family.py

Family tests and the decision rule need nothing. The classifier tests build a
tiny untrained model file on the fly, so they do not need the real age_model.pt.
"""
import numpy as np
import pytest

from classify.age_classifier import AgeClassifier, decide, make_classify_hook
from classify.family import are_close, find_families, is_family, link_close_people, make_family_hook


def person(x, group, w=100, y=100, h=300):
    """A person box of width w whose left edge is at x."""
    return {"box": [x, y, x + w, y + h], "confidence": 0.9, "face": None, "group": group}


# ================================================ FR-4.4 closeness
class TestCloseness:
    def test_close_when_centres_nearer_than_1_5_widths(self):
        # widths 100 -> limit 150 px; centres 140 px apart
        assert are_close([0, 0, 100, 300], [140, 0, 240, 300])

    def test_not_close_at_or_beyond_the_limit(self):
        assert not are_close([0, 0, 100, 300], [150, 0, 250, 300])  # exactly 150: not less than

    def test_average_width_of_the_two_boxes_is_used(self):
        # widths 100 and 200 -> average 150 -> limit 225 px; centres 50 and 250 -> 200 px
        assert are_close([0, 0, 100, 300], [150, 0, 350, 300])

    def test_threshold_is_configurable(self):
        assert not are_close([0, 0, 100, 300], [140, 0, 240, 300], closeness=1.0)

    def test_chains_join_one_cluster(self):
        people = [person(0, "ADULT"), person(130, "CHILD"), person(260, "ADULT"), person(900, "ADULT")]
        assert link_close_people(people) == [[0, 1, 2], [3]]


# ================================================ FR-4.5 family rule
class TestFamilyRule:
    def test_adult_with_child_is_family(self):
        assert is_family(["ADULT", "CHILD"])

    def test_adult_with_teen_is_family(self):
        assert is_family(["TEEN", "ADULT"])

    def test_adults_only_or_children_only_are_not(self):
        assert not is_family(["ADULT", "ADULT"])
        assert not is_family(["CHILD", "TEEN"])

    def test_one_person_is_not_a_family(self):
        assert not is_family(["ADULT"])

    def test_more_than_max_size_is_not_a_family(self):
        assert is_family(["ADULT"] * 5 + ["CHILD"], max_size=6)
        assert not is_family(["ADULT"] * 6 + ["CHILD"], max_size=6)

    def test_counts_for_a_frame(self):
        people = [
            person(0, "ADULT"), person(120, "CHILD"),        # family 1 (2 people)
            person(600, "ADULT"), person(720, "TEEN"), person(840, "CHILD"),  # family 2 (3 people)
            person(1500, "ADULT"),                            # alone
        ]
        assert find_families(people) == (2, 5)

    def test_families_do_not_change_individual_groups(self):
        people = [person(0, "ADULT"), person(120, "CHILD")]
        find_families(people)
        assert [p["group"] for p in people] == ["ADULT", "CHILD"]

    def test_hook_uses_zone_settings(self):
        people = [person(0, "ADULT"), person(140, "CHILD")]
        assert make_family_hook(closeness=1.5, max_size=6)(people) == (1, 2)
        assert make_family_hook(closeness=1.0, max_size=6)(people) == (0, 0)


# ================================================ TEEN threshold
class TestDecide:
    def test_without_threshold_the_most_likely_group_wins(self):
        assert decide({"CHILD": 0.2, "TEEN": 0.45, "ADULT": 0.35}) == "TEEN"

    def test_teen_needs_to_reach_the_threshold(self):
        p = {"CHILD": 0.2, "TEEN": 0.45, "ADULT": 0.35}
        assert decide(p, teen_threshold=0.6) == "ADULT"   # not sure enough: best of the others
        assert decide({"CHILD": 0.1, "TEEN": 0.7, "ADULT": 0.2}, teen_threshold=0.6) == "TEEN"

    def test_child_or_adult_when_teen_fails(self):
        assert decide({"CHILD": 0.4, "TEEN": 0.5, "ADULT": 0.1}, teen_threshold=0.6) == "CHILD"


# ================================================ classifier with a tiny model
@pytest.fixture(scope="module")
def tiny_model(tmp_path_factory):
    torch = pytest.importorskip("torch")
    from torch import nn
    from torchvision import models

    m = models.mobilenet_v2(weights=None)
    m.classifier[1] = nn.Linear(m.last_channel, 3)
    path = tmp_path_factory.mktemp("m") / "age_model.pt"
    torch.save({"arch": "mobilenet_v2", "classes": ["CHILD", "TEEN", "ADULT"], "img_size": 64,
                "mean": [0.485, 0.456, 0.406], "std": [0.229, 0.224, 0.225],
                "state_dict": m.state_dict(), "test_metrics": None}, path)
    return path


class TestClassifier:
    def test_every_face_gets_one_of_three_groups(self, tiny_model):
        ages = AgeClassifier(tiny_model)
        crops = [np.random.randint(0, 255, (120, 100, 3), dtype=np.uint8) for _ in range(3)]
        probs = ages.probabilities_many(crops)
        assert len(probs) == 3 and all(abs(sum(p.values()) - 1) < 1e-4 for p in probs)
        assert all(g in ("CHILD", "TEEN", "ADULT") for g in ages.predict_many(crops))
        assert ages.predict_many([]) == []

    def test_missing_model_gives_a_clear_message(self, tmp_path):
        with pytest.raises(FileNotFoundError, match="age_model"):
            AgeClassifier(tmp_path / "age_model.pt")

    def test_hook_classifies_faces_and_defaults_people_without_a_face(self, tiny_model):
        class Faces:  # first person has a face, second does not
            def add_faces(self, frame, persons):
                persons[0]["face"] = [10, 10, 60, 70]
                persons[1]["face"] = None

        class Ages:
            def predict_many(self, crops):
                assert len(crops) == 1 and crops[0].shape[2] == 3
                return ["CHILD"]

        frame = np.zeros((480, 640, 3), dtype=np.uint8)
        persons = [person(0, None), person(300, None)]
        make_classify_hook(Faces(), Ages(), no_face_group="ADULT")(frame, persons)
        assert [p["group"] for p in persons] == ["CHILD", "ADULT"]

    def test_hook_rejects_a_bad_default(self):
        with pytest.raises(ValueError):
            make_classify_hook(None, None, no_face_group="BABY")


# ------------------------------------------------------------- Day 6: main.py integration
class TestMainIntegration:
    BASE = {"age_model": "models/age_model.pt", "face_model": "models/blaze_face_short_range.tflite",
            "teen_threshold": None, "no_face_group": "ADULT",
            "family_closeness_factor": 1.5, "family_max_size": 6}

    def test_zone_from_portal_wins_over_config(self):
        import main
        policy = {"camera_zone": {"closeness_threshold": 2.0, "max_family_size": 4}}
        assert main.family_settings(self.BASE, policy) == (2.0, 4)

    def test_config_used_when_policy_has_no_zone(self):
        import main
        assert main.family_settings({**self.BASE, "family_max_size": 5}, {}) == (1.5, 5)

    def test_missing_model_falls_back_to_placeholders(self):
        import main
        from capture.capture import classify_all_adult, no_families
        cfg = {**self.BASE, "age_model": "models/not_there.pt"}
        classify, families, about = main.m2_hooks(cfg, {})
        assert classify is classify_all_adult and families is no_families
        assert "M2 off" in about and "not_there.pt" in about

    def test_real_hooks_when_both_models_exist(self, tiny_model, monkeypatch):
        import main
        import classify.face_detector as fd
        monkeypatch.setattr(fd.FaceFinder, "__init__", lambda self, *a, **k: None)  # no MediaPipe needed
        monkeypatch.setattr(fd.FaceFinder, "add_faces",
                            lambda self, frame, persons: [p.__setitem__("face", None) for p in persons])
        face = main.EDGE_DIR / self.BASE["face_model"]
        if not face.exists():
            pytest.skip("face model not downloaded")
        cfg = {**self.BASE, "age_model": str(tiny_model), "teen_threshold": 0.6, "no_face_group": "TEEN"}
        policy = {"camera_zone": {"closeness_threshold": 1.5, "max_family_size": 6}}
        classify, families, about = main.m2_hooks(cfg, policy)
        assert "M2 on" in about and "0.6" in about
        persons = [person(0, None), person(120, None)]
        classify(np.zeros((480, 640, 3), np.uint8), persons)
        assert [p["group"] for p in persons] == ["TEEN", "TEEN"]  # no face -> no_face_group
        assert families(persons) == (0, 0)  # teens only: not a family
