import pytest

from engine.decision_engine import DecisionEngine, cooldown_seconds, same_audience

T0 = 1_000_000.0  # a fixed "now" so tests never depend on the real clock


# ---------------------------------------------------------------- helpers
def ad(ad_id, target="ADULT", category="general", weight=5):
    return {"ad_id": ad_id, "title": f"Ad {ad_id}", "category": category,
            "target_tag": target, "importance_weight": weight}


def counts(child=0, teen=0, adult=0, family_groups=0, people_in_families=0):
    return {"total": child + teen + adult, "child": child, "teen": teen, "adult": adult,
            "family_groups": family_groups, "people_in_families": people_in_families,
            "camera_ok": True}


def policy(banned=(), default=()):
    return {"venue_id": 1, "banned_categories": list(banned), "default_playlist": list(default)}


def ids(playlist):
    return [a["ad_id"] for a in playlist]


@pytest.fixture
def engine():
    return DecisionEngine(base_cooldown_s=300)


# =================================================================
# Day 2 - Level 1: venue policy filter (FR-5.3, UC-13a)
# =================================================================
class TestLevel1Policy:
    def test_banned_category_is_removed(self, engine):
        ads = [ad(1, category="fast_food"), ad(2, category="banking")]
        result = engine.generate_playlist(counts(adult=3), ads, policy(banned=["fast_food"]), T0)
        assert ids(result) == [2]

    def test_policy_wins_even_when_ad_matches_audience(self, engine):
        # Family audience, the only FAMILY ad is fast_food and the venue bans it
        ads = [ad(1, target="FAMILY", category="fast_food", weight=10), ad(2, target="ADULT")]
        result = engine.generate_playlist(counts(child=2, adult=2, family_groups=1), ads,
                                          policy(banned=["fast_food"]), T0)
        assert 1 not in ids(result)

    def test_no_banned_categories_keeps_all_ads(self, engine):
        ads = [ad(1, category="toys"), ad(2, category="banking")]
        result = engine.generate_playlist(counts(), ads, policy(), T0)
        assert sorted(ids(result)) == [1, 2]

    def test_all_blocked_uses_last_valid_playlist_still_allowed(self, engine):
        # UC-13 alternative 2a, first part: a new ads.json arrives in which every
        # ad is banned, but the last valid playlist still has an allowed ad
        old_ads = [ad(1, category="banking", weight=9), ad(2, category="toys", weight=4)]
        engine.generate_playlist(counts(adult=2), old_ads, policy(), T0)   # last valid = [1, 2]
        new_ads = [ad(3, category="fast_food")]
        result = engine.generate_playlist(counts(adult=2), new_ads,
                                          policy(banned=["fast_food", "toys"]), T0 + 60)
        assert ids(result) == [1]   # ad 2 (toys) is now banned too, so only ad 1 stays

    def test_all_blocked_and_last_valid_unsafe_plays_default_playlist(self, engine):
        # UC-13 alternative 2a, second part
        ads = [ad(1, category="fast_food"), ad(2, category="energy_drink"), ad(5, category="banking")]
        engine.generate_playlist(counts(adult=1), ads[:2], policy(), T0)   # last valid = [1, 2]
        result = engine.generate_playlist(counts(adult=1), ads,
                                          policy(banned=["fast_food", "energy_drink", "banking"], default=[5]),
                                          T0 + 60)
        assert ids(result) == [5]

    def test_first_cycle_all_blocked_plays_default_playlist(self, engine):
        ads = [ad(1, category="fast_food"), ad(5, category="banking")]
        result = engine.generate_playlist(counts(adult=1), ads,
                                          policy(banned=["fast_food", "banking"], default=[5]), T0)
        assert ids(result) == [5]

    def test_all_blocked_logs_a_warning(self, engine, caplog):
        engine.generate_playlist(counts(), [ad(1, category="fast_food")], policy(banned=["fast_food"]), T0)
        assert "all ads blocked by venue policy" in caplog.text


# =================================================================
# Day 2 - Level 2: anti-fatigue cooldown (FR-5.4, UC-13b)
# =================================================================
class TestLevel2Cooldown:
    def test_cooldown_formula_matches_srds(self):
        # Cooldown = base x (11 - weight) / 10, base 300 s
        assert cooldown_seconds(10, 300) == 30
        assert cooldown_seconds(1, 300) == 300
        assert cooldown_seconds(6, 300) == 150

    def test_cooldown_weight_is_kept_inside_1_to_10(self):
        assert cooldown_seconds(15, 300) == cooldown_seconds(10, 300)
        assert cooldown_seconds(0, 300) == cooldown_seconds(1, 300)

    def test_same_audience_compares_child_teen_adult_family(self):
        assert same_audience(counts(adult=2), counts(adult=2))
        assert not same_audience(counts(adult=2), counts(adult=3))
        assert not same_audience(counts(adult=2, family_groups=1), counts(adult=2))
        assert not same_audience(counts(adult=2), None)  # first cycle

    def test_recently_played_ad_blocked_when_audience_same(self, engine):
        ads = [ad(1, weight=5), ad(2, weight=5)]
        c = counts(adult=3)
        engine.generate_playlist(c, ads, policy(), T0)
        engine.record_played(1, T0)
        result = engine.generate_playlist(c, ads, policy(), T0 + 60)  # cooldown for w5 = 180 s
        assert ids(result) == [2]

    def test_no_cooldown_when_audience_changes(self, engine):
        ads = [ad(1, weight=5), ad(2, weight=5)]
        engine.generate_playlist(counts(adult=3), ads, policy(), T0)
        engine.record_played(1, T0)
        result = engine.generate_playlist(counts(adult=4), ads, policy(), T0 + 60)
        assert sorted(ids(result)) == [1, 2]

    def test_ad_returns_after_its_cooldown_ends(self, engine):
        ads = [ad(1, weight=5), ad(2, weight=5)]
        c = counts(adult=3)
        engine.generate_playlist(c, ads, policy(), T0)
        engine.record_played(1, T0)
        result = engine.generate_playlist(c, ads, policy(), T0 + 180)  # exactly 180 s later
        assert 1 in ids(result)

    def test_cooldown_overrides_importance_weight(self, engine):
        # the weight 9 ad is still cooling down (cooldown 60 s), so it must not play
        ads = [ad(1, weight=9), ad(2, weight=1)]
        c = counts(adult=2)
        engine.generate_playlist(c, ads, policy(), T0)
        engine.record_played(1, T0)
        result = engine.generate_playlist(c, ads, policy(), T0 + 30)
        assert ids(result) == [2]

    def test_higher_weight_has_shorter_cooldown(self, engine):
        ads = [ad(1, weight=10), ad(2, weight=1)]
        c = counts(adult=2)
        engine.generate_playlist(c, ads, policy(), T0)
        engine.record_played(1, T0)
        engine.record_played(2, T0)
        result = engine.generate_playlist(c, ads, policy(), T0 + 40)  # w10 waits 30 s, w1 waits 300 s
        assert ids(result) == [1]

    def test_every_ad_in_cooldown_plays_oldest_played_ad(self, engine):
        # UC-13 alternative 3a
        ads = [ad(1, weight=5), ad(2, weight=5), ad(3, weight=5)]
        c = counts(adult=2)
        engine.generate_playlist(c, ads, policy(), T0)
        engine.record_played(2, T0 - 50)   # oldest
        engine.record_played(1, T0 - 20)
        engine.record_played(3, T0 - 10)
        result = engine.generate_playlist(c, ads, policy(), T0)
        assert ids(result) == [2]

    def test_banned_ad_never_comes_back_through_cooldown_fallback(self, engine):
        ads = [ad(1, category="fast_food"), ad(2)]
        c = counts(adult=2)
        engine.generate_playlist(c, ads, policy(banned=["fast_food"]), T0)
        engine.record_played(2, T0)
        result = engine.generate_playlist(c, ads, policy(banned=["fast_food"]), T0 + 10)
        assert ids(result) == [2]  # 3a picks only from allowed ads


# =================================================================
# Day 3 - Level 3: demographic priority (FR-5.5, FR-5.6, UC-13c)
# =================================================================
class TestLevel3Demographic:
    def test_dominant_group_ads_are_chosen(self, engine):
        ads = [ad(1, target="CHILD"), ad(2, target="TEEN"), ad(3, target="ADULT")]
        result = engine.generate_playlist(counts(child=4, adult=1), ads, policy(), T0)
        assert ids(result) == [1]

    def test_family_ads_match_when_family_group_present(self, engine):
        ads = [ad(1, target="ADULT"), ad(2, target="FAMILY"), ad(3, target="TEEN")]
        result = engine.generate_playlist(counts(child=1, adult=2, family_groups=1), ads, policy(), T0)
        assert sorted(ids(result)) == [1, 2]

    def test_family_ads_do_not_match_without_family_group(self, engine):
        ads = [ad(1, target="ADULT"), ad(2, target="FAMILY")]
        result = engine.generate_playlist(counts(adult=3), ads, policy(), T0)
        assert ids(result) == [1]

    def test_no_matching_ad_keeps_all_eligible_ads(self, engine):
        # pseudocode: "IF matching IS NOT EMPTY THEN eligible <- matching"
        ads = [ad(1, target="ADULT"), ad(2, target="TEEN")]
        result = engine.generate_playlist(counts(child=5), ads, policy(), T0)
        assert sorted(ids(result)) == [1, 2]

    def test_tie_rotates_round_robin(self, engine):
        ads = [ad(1, target="CHILD"), ad(3, target="ADULT")]
        tie = counts(child=2, adult=2)
        served = []
        for i in range(4):
            result = engine.generate_playlist(tie, ads, policy(), T0 + i * 1000)
            served.append(engine.last_served_group)
            assert len(result) == 1
        assert served == ["CHILD", "ADULT", "CHILD", "ADULT"]

    def test_three_way_tie_visits_every_group(self, engine):
        ads = [ad(1, target="CHILD"), ad(2, target="TEEN"), ad(3, target="ADULT")]
        tie = counts(child=1, teen=1, adult=1)
        served = []
        for i in range(3):
            engine.generate_playlist(tie, ads, policy(), T0 + i * 1000)
            served.append(engine.last_served_group)
        assert served == ["CHILD", "TEEN", "ADULT"]

    def test_last_served_group_is_stored(self, engine):
        engine.generate_playlist(counts(teen=3), [ad(1, target="TEEN")], policy(), T0)
        assert engine.last_served_group == "TEEN"

    def test_round_robin_continues_after_restart(self, engine, tmp_path):
        ads = [ad(1, target="CHILD"), ad(3, target="ADULT")]
        tie = counts(child=2, adult=2)
        engine.generate_playlist(tie, ads, policy(), T0)  # serves CHILD
        state = tmp_path / "engine_state.json"
        engine.save_state(state)

        restarted = DecisionEngine(base_cooldown_s=300)
        restarted.load_state(state)
        restarted.generate_playlist(tie, ads, policy(), T0 + 1000)
        assert restarted.last_served_group == "ADULT"

    def test_all_counts_zero_skips_level3(self, engine):
        # UC-13 alternative 4b: default order = importance weight only
        ads = [ad(1, target="CHILD", weight=3), ad(2, target="ADULT", weight=9), ad(3, target="TEEN", weight=6)]
        result = engine.generate_playlist(counts(), ads, policy(), T0)
        assert ids(result) == [2, 3, 1]
        assert engine.last_served_group is None


# =================================================================
# Day 3 - Level 4: importance weight (FR-5.7, UC-13d)
# =================================================================
class TestLevel4Weight:
    def test_sorted_by_weight_highest_first(self, engine):
        ads = [ad(1, weight=3), ad(2, weight=10), ad(3, weight=7)]
        result = engine.generate_playlist(counts(adult=2), ads, policy(), T0)
        assert ids(result) == [2, 3, 1]

    def test_equal_weights_keep_original_order(self, engine):
        ads = [ad(1, weight=5), ad(2, weight=5), ad(3, weight=5)]
        result = engine.generate_playlist(counts(adult=2), ads, policy(), T0)
        assert ids(result) == [1, 2, 3]

    def test_last_valid_playlist_is_saved(self, engine):
        ads = [ad(1, weight=2), ad(2, weight=8)]
        engine.generate_playlist(counts(adult=1), ads, policy(), T0)
        assert ids(engine.last_valid_playlist) == [2, 1]


# =================================================================
# Day 3 - full precedence with the sample data (FR-5.2)
# =================================================================
class TestFullPipeline:
    def test_hospital_family_audience(self, engine):
        import json
        from pathlib import Path
        data = Path(__file__).resolve().parents[1] / "engine" / "sample_data"
        ads = json.loads((data / "ads.json").read_text())
        hospital = json.loads((data / "policy_hospital.json").read_text())

        result = engine.generate_playlist(counts(child=2, adult=3, family_groups=1), ads, hospital, T0)
        # Level 1 drops 7 (fast_food) and 8 (energy_drink); Level 3 picks ADULT + FAMILY;
        # Level 4 sorts: 5 (w10), 6 (w8)
        assert ids(result) == [5, 6]

    def test_mall_child_audience(self, engine):
        import json
        from pathlib import Path
        data = Path(__file__).resolve().parents[1] / "engine" / "sample_data"
        ads = json.loads((data / "ads.json").read_text())
        mall = json.loads((data / "policy_mall.json").read_text())

        result = engine.generate_playlist(counts(child=4, adult=2), ads, mall, T0)
        assert ids(result) == [1, 2]
