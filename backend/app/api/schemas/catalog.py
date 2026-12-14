"""Pydantic response models for the catalog/dashboard endpoints (lane B)."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict

from app.domain.commands import CollectionCreateIn, CollectionUpdateIn, ProviderCreateIn

__all__ = ["CollectionCreateIn", "CollectionUpdateIn", "ProviderCreateIn"]


class SnapshotOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    status: str
    quality: str
    is_valid: bool
    started_at: datetime
    finished_at: datetime | None = None
    pages_expected: int | None = None
    pages_fetched: int
    items_count: int
    resolved_count: int
    unresolved_count: int
    duplicate_count: int
    error_count: int
    checksum: str | None = None
    invalid_reason: str | None = None
    last_verified_at: datetime | None = None


class CollectionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    name: str
    provider_id: uuid.UUID | None = None
    provider_slug: str | None = None
    provider_name: str | None = None
    source_id: uuid.UUID
    source_key: str | None = None
    country_code: str
    media_type: str
    kind: str
    origin: str
    date_basis: str
    source_label: str | None = None
    description: str | None = None
    filters: dict[str, Any] = {}
    quality_flags: dict[str, Any] = {}
    provider_names: list[str] = []
    is_local_filter: bool = False
    is_multi_provider: bool = False
    offer_types: list[str]
    sort_mode: str
    is_active: bool
    last_valid_snapshot_id: uuid.UUID | None = None
    latest_snapshot: SnapshotOut | None = None
    last_valid_snapshot: SnapshotOut | None = None


class CollectionListOut(BaseModel):
    items: list[CollectionOut]
    total: int


class GenreOut(BaseModel):
    id: int
    name: str


class GenreListOut(BaseModel):
    media_type: str
    items: list[GenreOut]


class SnapshotListOut(BaseModel):
    items: list[SnapshotOut]
    total: int
    page: int
    page_size: int


class SnapshotItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    position: int
    media_id: uuid.UUID | None = None
    media_type: str | None = None
    tmdb_id: int | None = None
    imdb_id: str | None = None
    tvdb_id: int | None = None
    poster_url: str | None = None
    title: str | None = None
    release_year: int | None = None
    resolution_status: str
    resolution_error: str | None = None
    source_item_id: str | None = None
    date_basis: str
    source_date_created: date | None = None
    availability_status: str | None = None
    source_offer_types: list[str] = []


class StaticItemsOut(BaseModel):
    """Stato di una collezione statica dopo una modifica degli item."""

    collection_id: uuid.UUID
    snapshot_id: uuid.UUID | None = None
    items_count: int
    added: int = 0
    skipped: int = 0
    removed: int = 0
    reordered: bool = False
    items: list[SnapshotItemOut] = []


class SourceSearchItemOut(BaseModel):
    source: str
    media_type: str | None = None
    tmdb_id: int | None = None
    imdb_id: str | None = None
    tvdb_id: int | None = None
    title: str
    year: int | None = None
    overview: str | None = None
    poster_url: str | None = None


class SourceSearchOut(BaseModel):
    source: str
    media_type: str
    query: str
    page: int = 1
    total: int
    items: list[SourceSearchItemOut]


class SnapshotItemListOut(BaseModel):
    items: list[SnapshotItemOut]
    total: int
    page: int
    page_size: int


class ProviderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    name: str
    kind: str
    logo_url: str | None = None
    website_url: str | None = None
    country_code: str
    tmdb_provider_id: str | None = None
    tmdb_provider_id_movie: str | None = None
    tmdb_provider_id_tv: str | None = None
    mapping_verified: bool
    mapping_verified_movie: bool = False
    mapping_verified_tv: bool = False
    justwatch_provider_id: str | None = None
    justwatch_verified: bool = False
    justwatch_movie_verified: bool = False
    justwatch_tv_verified: bool = False
    justwatch_movie_covered: bool = True
    justwatch_tv_covered: bool = True
    justwatch_monetization_types: list[str] = []
    tvdb_company_id: str | None = None
    collections_count: int
    movie_collections: int
    show_collections: int


class ProviderListOut(BaseModel):
    items: list[ProviderOut]
    total: int


class ProviderCandidateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    name: str
    suggested_slug: str
    sources: list[str]
    source_key: str
    tmdb_movie_id: str | None = None
    tmdb_tv_id: str | None = None
    justwatch_short_name: str | None = None
    justwatch_technical_name: str | None = None
    justwatch_monetization_types: list[str] = []
    tvdb_company_id: str | None = None
    logo_url: str | None = None
    country_code: str | None = None
    available_in_country: bool | None = None
    # Which media the candidate covers: "movie" | "tv" | "both" | "unknown".
    content_scope: str | None = None
    # Monetization types seen on the candidate's sampled offers (JustWatch
    # probe), most carried first. Empty = never measured.
    observed_offer_types: list[str] = []


class ProviderCatalogSourceOut(BaseModel):
    source_key: str
    status: str
    message: str
    count: int = 0


class ProviderCatalogOut(BaseModel):
    items: list[ProviderCandidateOut]
    sources: list[ProviderCatalogSourceOut]
    total: int


class SourceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    key: str
    name: str
    type: str
    base_url: str | None = None
    status: str
    status_message: str | None = None
    is_official: bool
    origin_default: str
    requires_contract: bool
    capabilities: dict[str, Any]
    credential_configured: bool
    connector_available: bool
    justwatch: dict[str, Any] | None = None
    last_healthcheck_at: datetime | None = None
    last_success_at: datetime | None = None


class SourceListOut(BaseModel):
    items: list[SourceOut]


class TVDbCompanyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    company_id: str
    name: str
    company_type: str | None = None
    slug: str | None = None
    country: str | None = None


class TVDbCompanyListOut(BaseModel):
    items: list[TVDbCompanyOut]
    total: int


class TVDbGenreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    genre_id: str
    name: str
    slug: str | None = None


class TVDbGenreListOut(BaseModel):
    items: list[TVDbGenreOut]
    total: int


class JustWatchGenreOut(BaseModel):
    """Categoria JustWatch: `short_name` è il valore che il filtro accetta."""

    model_config = ConfigDict(from_attributes=True)

    short_name: str
    name: str
    technical_name: str | None = None
    slug: str | None = None


class JustWatchGenreListOut(BaseModel):
    items: list[JustWatchGenreOut]
    total: int


class TVDbCatalogItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    item_id: str
    name: str
    year: str | None = None
    overview: str | None = None
    image: str | None = None
    score: float | None = None
    slug: str | None = None


class TVDbCatalogOut(BaseModel):
    items: list[TVDbCatalogItemOut]
    total: int
    country: str
    language: str
    genre_id: str | None = None
    year: int | None = None


class EpisodeEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    media_id: uuid.UUID
    title: str | None = None
    event_type: str
    season_number: int
    episode_number: int | None = None
    occurred_at: datetime | None = None
    source_key: str | None = None


class EpisodeEventListOut(BaseModel):
    items: list[EpisodeEventOut]
    total: int


class SourceHealthcheckOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    source_id: uuid.UUID
    source_key: str
    ok: bool
    status: str
    latency_ms: int | None = None
    message: str
    checked_at: datetime


class AcquireOut(BaseModel):
    job_id: uuid.UUID
    collection_id: uuid.UUID
    status: str
    snapshot_id: uuid.UUID | None = None


class DashboardAlertOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    severity: str
    message: str
    details: dict[str, Any]


class DashboardOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    counters: dict[str, int]
    alerts: list[DashboardAlertOut]
    recent_snapshots: list[dict[str, Any]]
    recent_jobs: list[dict[str, Any]]
    recent_sync_runs: list[dict[str, Any]]
    sources: list[dict[str, Any]]
    api_usage: dict[str, Any] = {}
