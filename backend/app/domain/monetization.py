"""Monetization helpers: a provider's payment profile is *measured*, not guessed.

JustWatch answers two different questions about the same package: the capability
it *declares* (``Package.monetizationTypes``) and what its catalog actually
carries. Measured on 2026-11-30 over the 12 biggest Italian packages, the two
diverge on 8 of 12: ``itu`` (Apple TV Store) declares ``FLATRATE``/``FREE`` and
has zero flatrate titles; ``amz`` declares only ``BUY``/``RENT`` and carries one
flatrate item; ``tvi`` lists ``BUY`` first and is 100% flatrate.

Anything durable therefore reads a *measured profile*: the offer types ordered
by how many titles carry them (see
:meth:`app.integrations.justwatch.client.JustWatchClient.offer_type_profile`).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence

from app.domain.enums import OfferType

#: Map one offer type onto the provider kind shown in the app.
KIND_BY_OFFER_TYPE = {
    "FLATRATE": "SVOD",
    "ADS": "AVOD",
    "FREE": "AVOD",
    "RENT": "TVOD",
    "BUY": "TVOD",
    "CINEMA": "CINEMA",
}


def derive_provider_kind(ordered_offer_types: Sequence[str]) -> str:
    """Kind of a provider from its offer types, most present first.

    ``ordered_offer_types`` is a measured profile order, or the declared
    capability when no measurement is available. ``STORE`` is reserved for a
    package that only sells: ``BUY`` alone, with no rental and no subscription.
    Everything else follows the leading type, because ``TVOD`` is the app's
    label for "pay per title" whether that means rent or buy.
    """
    known = [str(value).upper() for value in ordered_offer_types if str(value or "").strip()]
    if not known:
        return "SVOD"
    leading = known[0]
    if leading == "BUY" and "RENT" not in known and "FLATRATE" not in known:
        return "STORE"
    return KIND_BY_OFFER_TYPE.get(leading, "SVOD")


def profile_order(profile: Mapping[str, int] | Sequence[str] | None) -> list[str]:
    """Offer types of a measured profile, biggest catalog first."""
    if not profile:
        return []
    if isinstance(profile, Mapping):
        ordered = sorted(profile.items(), key=lambda item: (-int(item[1]), str(item[0])))
        return [str(value).upper() for value, _ in ordered]
    return [str(value).upper() for value in profile if str(value or "").strip()]


def collection_offer_types(
    profile: Mapping[str, int] | Sequence[str] | None,
    declared: Sequence[str] | None = None,
) -> list[str]:
    """Offer types the app can store on a collection or an availability row.

    Measured order first, then the declared capability: the profile is a
    top-100 sample, so a type that only lives in the tail (Timvision's single
    RENT and BUY titles) would be filtered out without the union. A
    declared-but-empty type adds nothing, because the connector post-filter
    keeps a title only when it really carries an offer of an allowed type.
    ``CINEMA`` stays out: it is measured but is not an ``OfferType``.
    """
    supported = {value.value for value in OfferType}
    out: list[str] = []
    for value in (*profile_order(profile), *(declared or ())):
        upper = str(value).upper()
        if upper in supported and upper not in out:
            out.append(upper)
    return out


def primary_offer_type(item_types: Iterable[str], preferred: Sequence[str]) -> str | None:
    """Offer type to write on one availability row.

    ``preferred`` is the provider's measured order; the item's own types win, so
    a rental-only title inside a mixed collection is never filed as flatrate.
    """
    own = {str(value).upper() for value in item_types if str(value or "").strip()}
    if not own:
        return str(preferred[0]).upper() if preferred else None
    for candidate in preferred:
        if str(candidate).upper() in own:
            return str(candidate).upper()
    return sorted(own)[0]
