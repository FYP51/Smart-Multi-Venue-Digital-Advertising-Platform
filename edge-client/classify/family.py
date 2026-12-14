"""Family groups in one frame (Module M2, Day 5, FR-4.4, FR-4.5, FR-4.8).

FR-4.4  Two people are linked when the distance between their box centres is
        less than closeness x the average width of their two boxes
        (default closeness 1.5). Linked people form clusters (chains count:
        if A is near B and B is near C, all three are one cluster).
FR-4.5  A cluster of 2 to max_size people (default 6) with at least one ADULT
        and at least one CHILD or TEEN is a Family group. This is a group count
        only: it does not change anyone's own CHILD/TEEN/ADULT group.
FR-4.8  closeness and max_size come from the camera zone settings
        (policy.json camera_zone: closeness_threshold, max_family_size).

Output for capture.AudienceCapture: (family_groups, people_in_families).
"""
from __future__ import annotations

import math


def _centre_and_width(box):
    x1, y1, x2, y2 = box
    return (x1 + x2) / 2, (y1 + y2) / 2, x2 - x1


def are_close(box_a, box_b, closeness: float = 1.5) -> bool:
    ax, ay, aw = _centre_and_width(box_a)
    bx, by, bw = _centre_and_width(box_b)
    return math.hypot(ax - bx, ay - by) < closeness * (aw + bw) / 2


def link_close_people(persons: list[dict], closeness: float = 1.5) -> list[list[int]]:
    """Clusters of person indexes (union-find over every close pair)."""
    parent = list(range(len(persons)))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(persons)):
        for j in range(i + 1, len(persons)):
            if are_close(persons[i]["box"], persons[j]["box"], closeness):
                parent[root(i)] = root(j)

    clusters: dict[int, list[int]] = {}
    for i in range(len(persons)):
        clusters.setdefault(root(i), []).append(i)
    return sorted(clusters.values(), key=lambda c: c[0])


def is_family(groups: list[str], max_size: int = 6) -> bool:
    return (2 <= len(groups) <= max_size
            and "ADULT" in groups
            and ("CHILD" in groups or "TEEN" in groups))


def find_families(persons: list[dict], closeness: float = 1.5, max_size: int = 6) -> tuple[int, int]:
    """(family_groups, people_in_families) for one frame. Persons need box and group."""
    families = [c for c in link_close_people(persons, closeness)
                if is_family([persons[i]["group"] for i in c], max_size)]
    return len(families), sum(len(c) for c in families)


def make_family_hook(closeness: float = 1.5, max_size: int = 6):
    """The `find_families` function for capture.AudienceCapture."""
    return lambda persons: find_families(persons, closeness, max_size)
