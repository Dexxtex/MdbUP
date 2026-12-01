"""Payment profile rules: kind, collection types and the primary offer type.

The numbers in the parametrised cases are the profiles measured on 2026-11-30
over the Italian packages (see ``.tmp/probe_jw_monetization_matrix.py`` in the
operator's local working copy).
"""

from __future__ import annotations

import pytest

from app.domain.monetization import (
    collection_offer_types,
    derive_provider_kind,
    primary_offer_type,
    profile_order,
)


@pytest.mark.parametrize(
    ("profile", "expected"),
    [
        # Measured: nfx 8509 FLATRATE, prv 9707 FLATRATE + 72 FREE.
        ({"FLATRATE": 8509}, "SVOD"),
        ({"FLATRATE": 9707, "FREE": 72}, "SVOD"),
        # Measured: amz 16410 RENT + 17089 BUY, itu 11685 RENT + 12961 BUY.
        ({"BUY": 17089, "RENT": 16410}, "TVOD"),
        ({"BUY": 12961, "RENT": 11685}, "TVOD"),
        # Declared capability of the store (no measurement yet).
        (["BUY", "RENT"], "TVOD"),
        # Plex and RaiPlay are ad-supported, not subscription.
        ({"ADS": 5607}, "AVOD"),
        ({"ADS": 2441, "FLATRATE": 9, "FREE": 4}, "AVOD"),
        # Rakuten: RENT 7123, BUY 7468, ADS 1387.
        ({"BUY": 7468, "RENT": 7123, "ADS": 1387}, "TVOD"),
        ({"CINEMA": 12}, "CINEMA"),
        # A package that only sells is a store; renters are TVOD.
        ({"BUY": 120}, "STORE"),
        # Nothing measured and nothing declared: keep the legacy label.
        ({}, "SVOD"),
        ([], "SVOD"),
        (["UNKNOWN"], "SVOD"),
    ],
)
def test_derive_provider_kind(profile, expected) -> None:
    assert derive_provider_kind(profile) == expected


def test_profile_order_is_biggest_first_with_a_stable_tie_break() -> None:
    profile = {"FREE": 72, "FLATRATE": 72, "RENT": 0}
    assert profile_order(profile) == ["FLATRATE", "FREE", "RENT"]
    assert profile_order(["RENT", "BUY"]) == ["RENT", "BUY"]
    assert profile_order(None) == []


def test_collection_types_stay_inside_the_app_enum() -> None:
    # CINEMA is measured but is not an OfferType: it cannot reach the column.
    assert collection_offer_types({"CINEMA": 9, "RENT": 4, "BUY": 1}) == ["RENT", "BUY"]
    assert collection_offer_types({"CINEMA": 9}) == []


def test_collection_types_union_measured_order_and_declared_capability() -> None:
    """The sample is a top-100: a tail-only type must survive the allow-list.

    Measured on Timvision (2026-11-30): profile {FLATRATE: 100}, but the
    catalogue carries one RENT and one BUY title that the sample never sees.
    """
    assert collection_offer_types({"FLATRATE": 100}, ["BUY", "FLATRATE", "RENT"]) == [
        "FLATRATE",
        "BUY",
        "RENT",
    ]
    # Declared-but-empty types are harmless: the post-filter requires a real
    # offer on the title, so they add nothing but cost nothing.
    assert collection_offer_types({"RENT": 5, "BUY": 2}, ["FLATRATE"]) == [
        "RENT",
        "BUY",
        "FLATRATE",
    ]
    assert collection_offer_types(None, ["ads"]) == ["ADS"]
    assert collection_offer_types(None, None) == []
    assert collection_offer_types({"CINEMA": 3}, ["CINEMA"]) == []


def test_primary_offer_type_prefers_the_item_over_the_collection() -> None:
    preferred = ["FLATRATE", "FREE"]
    # A rental title inside a mixed collection keeps its own type.
    assert primary_offer_type({"RENT"}, preferred) == "RENT"
    assert primary_offer_type({"FREE"}, preferred) == "FREE"
    # No own types: the collection's measured order decides.
    assert primary_offer_type(set(), preferred) == "FLATRATE"
    # No preference at all: deterministic pick.
    assert primary_offer_type({"BUY", "RENT"}, []) == "BUY"
    assert primary_offer_type(set(), []) is None
