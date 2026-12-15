import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useCreateCollection, useCreatePreview, useStartRun, useUpdateCollection } from "../hooks/mutations";
import {
  useBindings,
  useCollection,
  useCollections,
  useGenres,
  useJustWatchGenres,
  usePreview,
  useProviders,
  useSettings,
  useSnapshotItems,
} from "../hooks/queries";
import type {
  Binding,
  BuilderSource,
  Collection,
  CollectionKind,
  CombineMode,
  MediaType,
  OfferType,
  SnapshotItem,
} from "../api/types";
import { useCountry } from "../app/country-context";
import { CollectionSourceBadge } from "../components/ui/badges";
import { SnapshotStatusPill, StatusPill } from "../components/ui/status-pill";
import { Drawer } from "../components/ui/drawer";
import {
  collectionProviderName,
  bindingScheduleLabel,
} from "../lib/collections";
import {
  buildCollectionPayload,
  builderInputFromForm,
  builderProvenanceLabel,
  formStateFromCollection,
  hasTmdbMapping,
  providerCoveredMedia,
  resolveDefaultSource,
  type CollectionBuilderFormState,
} from "../lib/collection-builder";
import {
  previewEntries,
  previewListTruncated,
  previewStateLabel,
  previewStateTone,
  snapshotKeyByLabel,
  type PreviewEntry,
} from "../lib/preview-plan";
import {
  JUSTWATCH_KINDS,
  hasJustWatchMapping,
  isJustWatchSource,
  justWatchBindingNotice,
} from "../lib/justwatch";
import { countryName } from "../lib/countries";
import { formatNumber } from "../lib/format";
import { ErrorState, InlineNotice, TableSkeleton } from "../components/ui/feedback";
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Field,
  Input,
  PageHeader,
  RangeSlider,
  SectionLabel,
  Select,
  Switch,
  Textarea,
  ToggleChip,
} from "../components/ui/primitives";
import { CountrySelect } from "../components/ui/country-select";
import { IconArrowRight, IconFilter, IconLayers, IconSearch } from "../components/ui/icons";

const KIND_LABELS: Record<CollectionKind, string> = {
  CATALOG: "Catalogo / genere",
  RECENTLY_ADDED: "Appena rilevati",
  CUSTOM_FILTER: "Combinata multi-provider",
  CHART: "Classifica",
  UPCOMING: "In arrivo",
  STATIC: "Statica",
};

const JUSTWATCH_KIND_LABELS: Record<CollectionKind, string> = {
  CATALOG: "Catalogo",
  RECENTLY_ADDED: "Novità",
  CUSTOM_FILTER: "Combinata multi-provider",
  CHART: "Classifica",
  UPCOMING: "In arrivo",
  STATIC: "Statica",
};

const MONETIZATION_OPTIONS = [
  { value: "FLATRATE", label: "Flatrate" },
  { value: "RENT", label: "Noleggio" },
  { value: "BUY", label: "Acquisto" },
  { value: "ADS", label: "Con pubblicità" },
  { value: "FREE", label: "Gratis" },
];

const SOURCE_OPTIONS: readonly {
  value: BuilderSource;
  label: string;
  description: string;
}[] = [
  {
    value: "justwatch",
    label: "JustWatch",
    description: "Aggregatore: catalogo, novità, in arrivo e classifiche.",
  },
  {
    value: "tmdb",
    label: "TMDb",
    description: "Catalogo ufficiale TMDb con filtri locali.",
  },
  {
    value: "combined",
    label: "Combinata locale",
    description: "Unione o intersezione di snapshot JustWatch e TMDb.",
  },
  {
    value: "static",
    label: "Collezione statica",
    description: "Lista curata a mano: aggiungi titoli da Esplora Sorgenti.",
  },
];

const COMBINE_MODE_OPTIONS: readonly { value: CombineMode; label: string }[] = [
  { value: "UNION", label: "Unione" },
  { value: "INTERSECTION", label: "Intersezione" },
];

const COLLECTION_KINDS: readonly CollectionKind[] = [
  "CATALOG",
  "RECENTLY_ADDED",
  "CUSTOM_FILTER",
  "CHART",
  "UPCOMING",
];

function isCollectionKind(value: string | null): value is CollectionKind {
  return value != null && COLLECTION_KINDS.includes(value as CollectionKind);
}

const SORT_OPTIONS = [
  { value: "vote_average.desc", label: "Voto medio decrescente" },
  { value: "vote_count.desc", label: "Numero voti decrescente" },
  { value: "release_date.desc", label: "Anno decrescente" },
  { value: "title.asc", label: "Titolo A-Z" },
  { value: "popularity.desc", label: "Popolarità decrescente" },
];

function isFullCatalog(collection: Collection): boolean {
  return collection.kind === "CATALOG" && !collection.filters?.with_genres;
}

/* ------------------------------------------------------------------ */
/* Piccoli componenti della vista                                      */
/* ------------------------------------------------------------------ */

function CriteriaRow({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-line/60 py-3 last:border-0 sm:flex-row sm:items-center sm:gap-4">
      <div className="w-44 shrink-0">
        <p className="text-[0.78rem] font-medium text-ink">{label}</p>
        {hint ? <p className="mt-0.5 text-[0.68rem] text-ink-faint">{hint}</p> : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function PreviewRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/60 py-2 last:border-0">
      <dt className="text-[0.7rem] text-ink-faint">{label}</dt>
      <dd className="text-right text-[0.72rem] font-medium text-ink">{value}</dd>
    </div>
  );
}

function PreviewEntryRow({
  entry,
  direction,
  snapshotByKey,
}: {
  entry: PreviewEntry;
  direction: "add" | "remove";
  snapshotByKey: Map<string, SnapshotItem>;
}) {
  const snapshot = snapshotByKey.get(entry.label);
  const title = snapshot?.title ?? null;
  const year = snapshot?.release_year ?? null;
  return (
    <li
      className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
        direction === "add"
          ? "border-success/25 bg-success-soft/40 text-success"
          : "border-danger/25 bg-danger-soft/40 text-danger"
      }`}
    >
      <span aria-hidden="true" className="font-semibold">
        {direction === "add" ? "+" : "−"}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium">
        {title ?? entry.value}
        {year ? <span className="ml-1 font-normal text-ink-muted">{year}</span> : null}
      </span>
      <span className="rounded border border-line bg-surface-inset px-1.5 py-0.5 font-mono text-[0.62rem] text-ink-muted">
        {entry.media} · {entry.idType} {entry.value}
      </span>
    </li>
  );
}

function EvaluationStatus({
  text,
  tone,
}: {
  text: string;
  tone: "success" | "neutral" | "warning" | "danger";
}) {
  return (
    <StatusPill
      label={text}
      tone={tone === "success" ? "success" : tone === "warning" ? "warning" : tone === "danger" ? "danger" : "neutral"}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Pagina                                                              */
/* ------------------------------------------------------------------ */

export default function CollectionEditPage() {
  const { collectionId } = useParams<{ collectionId: string }>();
  const isEdit = Boolean(collectionId);
  const [searchParams] = useSearchParams();
  const querySource = searchParams.get("source") ?? searchParams.get("source_key");
  const initialSource: BuilderSource =
    querySource === "tmdb" ||
    querySource === "justwatch" ||
    querySource === "combined" ||
    querySource === "static"
      ? querySource
      : "justwatch";
  const kindParam = searchParams.get("kind");
  const initialKind: CollectionKind = isCollectionKind(kindParam)
    ? kindParam
    : initialSource === "combined"
      ? "CUSTOM_FILTER"
      : initialSource === "static"
        ? "STATIC"
        : "CATALOG";
  const initialMedia: MediaType = searchParams.get("media_type") === "SHOW" ? "SHOW" : "MOVIE";
  const { country, setCountry } = useCountry();
  const collection = useCollection(collectionId);
  const providers = useProviders(collection.data?.country_code ?? country);
  const settings = useSettings();
  const create = useCreateCollection();
  const update = useUpdateCollection(collectionId ?? "");
  const bindings = useBindings(collectionId ? { collectionId } : undefined);
  const createPreview = useCreatePreview();
  const startRun = useStartRun();
  const navigate = useNavigate();

  const [sourceKey, setSourceKey] = useState<BuilderSource>(initialSource);
  const [sourceTouched, setSourceTouched] = useState(Boolean(querySource));
  const [providerId, setProviderId] = useState(searchParams.get("provider") ?? "");
  const [mediaType, setMediaType] = useState<MediaType>(initialMedia);
  const [kind, setKind] = useState<CollectionKind>(initialKind);
  const [combineMode, setCombineMode] = useState<CombineMode>(
    searchParams.get("combine_mode") === "INTERSECTION" ? "INTERSECTION" : "UNION",
  );
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [monetization, setMonetization] = useState<OfferType>("FLATRATE");
  const [genreIds, setGenreIds] = useState<number[]>([]);
  const [sourceCollectionId, setSourceCollectionId] = useState("");
  const [sourceCollectionIds, setSourceCollectionIds] = useState<string[]>(
    searchParams.getAll("source_collection_ids"),
  );
  const [sharedSnapshotId, setSharedSnapshotId] = useState("");
  const [excludeGenreIds, setExcludeGenreIds] = useState<number[]>([]);
  const [minVoteAverage, setMinVoteAverage] = useState("");
  const [minVoteCount, setMinVoteCount] = useState("");
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [jwGenres, setJwGenres] = useState<string[]>([]);
  const [jwGenreQuery, setJwGenreQuery] = useState("");
  const [originalLanguage, setOriginalLanguage] = useState("");
  const [localSortBy, setLocalSortBy] = useState("vote_average.desc");
  const [windowDays, setWindowDays] = useState("14");
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [genreQuery, setGenreQuery] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewDrawerOpen, setPreviewDrawerOpen] = useState(false);

  const preview = usePreview(previewId ?? undefined);
  // I titoli dello snapshot arricchiscono le chiavi del piano (TMDb/IMDb).
  const snapshotLookup = useSnapshotItems(
    preview.data?.snapshot_id ? preview.data.snapshot_id : undefined,
    200,
  );

  const snapshotByKey = useMemo(() => {
    const map = new Map<string, SnapshotItem>();
    for (const item of snapshotLookup.data?.items ?? []) {
      for (const key of snapshotKeyByLabel(item)) map.set(key, item);
    }
    return map;
  }, [snapshotLookup.data]);


  const defaultSource = resolveDefaultSource(settings.data?.default_source);
  const isCombined = sourceKey === "combined";
  const isStatic = sourceKey === "static";

  useEffect(() => {
    if (isEdit || sourceTouched || !settings.isSuccess) return;
    setSourceKey(defaultSource);
  }, [defaultSource, isEdit, sourceTouched, settings.isSuccess]);

  const genres = useGenres(mediaType);
  const justwatchGenres = useJustWatchGenres(sourceKey === "justwatch" && kind === "CATALOG");
  const collections = useCollections({
    providerId: kind === "CUSTOM_FILTER" || isCombined ? "" : providerId,
    mediaType,
  });
  const fullCatalogs = useMemo(
    () => (collections.data ?? []).filter(isFullCatalog),
    [collections.data],
  );

  useEffect(() => {
    const data = collection.data;
    if (!data) return;
    const form = formStateFromCollection(data);
    setSourceKey(form.sourceKey);
    setSourceTouched(true);
    setProviderId(form.providerId);
    setMediaType(form.mediaType);
    setKind(form.kind);
    setCombineMode(form.combineMode);
    setName(form.name);
    setSlug(form.slug);
    setDescription(form.description);
    setMonetization(form.monetization);
    setGenreIds(form.genreIds);
    setSourceCollectionId(form.sourceCollectionId);
    setSourceCollectionIds(form.sourceCollectionIds);
    setSharedSnapshotId(form.sharedSnapshotId);
    setExcludeGenreIds(form.excludeGenreIds);
    setMinVoteAverage(form.minVoteAverage);
    setMinVoteCount(form.minVoteCount);
    setYearFrom(form.yearFrom);
    setYearTo(form.yearTo);
    setJwGenres(form.jwGenres);
    setOriginalLanguage(form.originalLanguage);
    setLocalSortBy(form.localSortBy);
    setWindowDays(form.windowDays);
    setIsActive(form.isActive);
  }, [collection.data]);

  const tmdbProviders = useMemo(
    () => (providers.data ?? []).filter((provider) => hasTmdbMapping(provider, mediaType)),
    [providers.data, mediaType],
  );
  const justwatchProviders = useMemo(
    () => (providers.data ?? []).filter((provider) => hasJustWatchMapping(provider)),
    [providers.data],
  );
  const providerOptions = isCombined
    ? (providers.data ?? [])
    : sourceKey === "justwatch"
      ? justwatchProviders
      : tmdbProviders.length > 0
        ? tmdbProviders
        : (providers.data ?? []);
  const isJustWatch = isJustWatchSource(sourceKey);
  const genreList = useMemo(() => genres.data?.items ?? [], [genres.data]);
  const genreName = useMemo(() => {
    const map = new Map<number, string>();
    for (const genre of genreList) map.set(genre.id, genre.name);
    return map;
  }, [genreList]);
  const visibleGenres = genreQuery.trim()
    ? genreList.filter((genre) => genre.name.toLowerCase().includes(genreQuery.trim().toLowerCase()))
    : genreList;
  const selectedProvider = providerOptions.find((provider) => provider.id === providerId);
  const selectedCoverage = selectedProvider ? providerCoveredMedia(selectedProvider) : null;
  const lockMovie = selectedCoverage !== null && !selectedCoverage.movie;
  const lockShow = selectedCoverage !== null && !selectedCoverage.tv;
  const selectedSources = (collections.data ?? []).filter((item) =>
    sourceCollectionIds.includes(item.id),
  );
  const sourceCollectionOptions = (collections.data ?? []).filter((item) => item.id !== collectionId);

  // Il provider riconosce il proprio tipo media (solo film o solo serie).
  useEffect(() => {
    if (isEdit) return;
    const provider = (providers.data ?? []).find((item) => item.id === providerId);
    if (!provider) return;
    const covered = providerCoveredMedia(provider);
    if (covered.movie === covered.tv) return;
    const recognized: MediaType = covered.movie ? "MOVIE" : "SHOW";
    if (mediaType === recognized) return;
    setMediaType(recognized);
    setGenreIds([]);
    setExcludeGenreIds([]);
  }, [isEdit, providers.data, providerId, mediaType]);

  const matchingBinding: Binding | undefined = useMemo(
    () => (bindings.data ?? []).find((binding) => binding.collection_id === collectionId),
    [bindings.data, collectionId],
  );
  const snapshotAvailable = Boolean(
    collection.data?.last_valid_snapshot ?? collection.data?.latest_snapshot?.is_valid,
  );

  const currentForm: CollectionBuilderFormState = {
    sourceKey,
    providerId,
    mediaType,
    kind,
    combineMode,
    name,
    slug,
    description,
    monetization,
    genreIds,
    sourceCollectionId,
    sourceCollectionIds,
    sharedSnapshotId,
    excludeGenreIds,
    minVoteAverage,
    minVoteCount,
    yearFrom,
    yearTo,
    jwGenres,
    originalLanguage,
    localSortBy,
    windowDays,
    isActive,
  };
  const currentInput = builderInputFromForm(currentForm);
  const savedForm = useMemo(
    () => (collection.data ? formStateFromCollection(collection.data) : null),
    [collection.data],
  );
  const savedInput = savedForm ? builderInputFromForm(savedForm) : null;
  const formDirty =
    isEdit &&
    savedInput !== null &&
    JSON.stringify(buildCollectionPayload(currentInput)) !==
      JSON.stringify(buildCollectionPayload(savedInput));

  // Valutazione live: in modifica si calcola un piano source-only (o il diff del
  // binding) appena la collezione e lo snapshot sono disponibili. In creazione
  // non esiste ancora un id: la card lo dice invece di inventare un numero.
  const startedFor = useRef<string | null>(null);
  const runEvaluation = () => {
    if (!collectionId || !collection.data || !snapshotAvailable) return;
    const payload = matchingBinding
      ? {
          collection_id: collectionId,
          target_id: matchingBinding.target_id,
          mode: matchingBinding.mode,
          thresholds: {
            max_removal_pct: matchingBinding.max_removal_pct,
            max_removal_abs: matchingBinding.max_removal_abs,
          },
        }
      : { collection_id: collectionId };
    createPreview
      .mutateAsync(payload)
      .then((accepted) => setPreviewId(accepted.preview_id))
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!isEdit || !collectionId || !collection.data || !snapshotAvailable || bindings.isPending) {
      return;
    }
    const key = `${collectionId}:${matchingBinding?.id ?? "source"}`;
    if (startedFor.current === key) return;
    startedFor.current = key;
    runEvaluation();
    // Il ricalcolo dipende da collezione e binding: i mutanti sono stabili.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEdit, collectionId, collection.data, snapshotAvailable, matchingBinding?.id, bindings.isPending]);

  if (isEdit && collection.isPending) {
    return (
      <>
        <PageHeader eyebrow="Collezioni dinamiche" title="Modifica collezione" />
        <TableSkeleton rows={4} />
      </>
    );
  }
  if (isEdit && collection.isError) {
    return (
      <>
        <PageHeader eyebrow="Collezioni dinamiche" title="Modifica collezione" />
        <ErrorState error={collection.error} onRetry={() => void collection.refetch()} />
      </>
    );
  }

  const onSubmit = () => {
    setFormError(null);
    if (!isCombined && !isStatic && kind !== "CUSTOM_FILTER" && !providerId) {
      setFormError("Seleziona un provider.");
      return;
    }
    if (isCombined) {
      const selected = (collections.data ?? []).filter((item) =>
        sourceCollectionIds.includes(item.id),
      );
      const hasJustWatch = selected.some((item) => isJustWatchSource(item.source_key));
      const hasTmdb = selected.some((item) => item.source_key === "tmdb");
      if (sourceCollectionIds.length < 2 || !hasJustWatch || !hasTmdb) {
        setFormError("Seleziona almeno una collezione JustWatch e una TMDb per la combinata locale.");
        return;
      }
    }
    if (sourceKey === "justwatch" && !providerOptions.some((item) => item.id === providerId)) {
      setFormError("Seleziona un provider con package JustWatch configurato.");
      return;
    }
    if (sourceKey === "justwatch" && !JUSTWATCH_KINDS.includes(kind)) {
      setFormError("JustWatch supporta Catalogo, Novità, In arrivo e Classifica.");
      return;
    }
    if (!name.trim()) {
      setFormError("Inserisci un nome.");
      return;
    }
    if (!isEdit && !slug.trim()) {
      setFormError("Inserisci uno slug.");
      return;
    }
    if (sourceKey === "tmdb" && kind === "RECENTLY_ADDED" && !sourceCollectionId) {
      setFormError("Seleziona la collezione catalogo da usare come baseline.");
      return;
    }
    if (sourceKey === "tmdb" && kind === "CUSTOM_FILTER" && sourceCollectionIds.length === 0) {
      setFormError("Seleziona almeno una collezione sorgente per la raccolta combinata.");
      return;
    }
    const days = Number(windowDays);
    if (
      sourceKey === "tmdb" &&
      kind === "RECENTLY_ADDED" &&
      (!Number.isFinite(days) || days < 1 || days > 90)
    ) {
      setFormError("La finestra deve essere tra 1 e 90 giorni.");
      return;
    }
    const base = buildCollectionPayload(currentInput);
    if (isEdit) {
      update.mutate(base, { onSuccess: () => navigate(`/app/collections/${collectionId}`) });
    } else if (sourceKey === "static") {
      void create.mutateAsync(base).then((created) => navigate(`/app/collections/${created.id}`));
    } else {
      create.mutate(base, { onSuccess: () => navigate("/app/collections") });
    }
  };

  const sourceNotice = isStatic
    ? "Una collezione statica è una lista curata a mano: nessun provider e nessuna acquisizione. I titoli si aggiungono da Esplora Sorgenti."
    : isCombined
      ? "La combinata locale fonde o interseca gli snapshot JustWatch e TMDb già acquisiti."
      : isJustWatch
        ? "JustWatch usa il package JustWatch configurato sul provider, verificato o manuale; film e serie restano separati."
        : "Il provider determina il catalogo TMDb; film e serie restano separati.";

  /* ----------------------------- valutazione live ----------------------------- */

  const previewState = createPreview.isPending || (previewId && preview.isPending)
    ? "loading"
    : preview.data?.state ?? null;
  const previewRunning = preview.data?.state === "RUNNING";
  const previewLoading = previewState === "loading" || previewRunning;
  const previewReady = preview.data?.state === "READY";
  const previewBlocked = preview.data?.state === "BLOCKED";
  const previewFailed = preview.data?.state === "FAILED";
  const previewHasPlan = previewReady || previewBlocked;
  const previewCounts = previewHasPlan ? preview.data?.counts ?? null : null;
  const liveCount = previewCounts
    ? matchingBinding
      ? previewCounts.to_add + previewCounts.unchanged
      : previewCounts.to_add
    : null;
  const evaluationMessage = !isEdit
    ? "Salva la collezione per valutare i titoli corrispondenti."
    : !snapshotAvailable
      ? "Nessuno snapshot valido: acquisisci la collezione per la valutazione live."
      : createPreview.isError
        ? "Valutazione non disponibile: controlla il messaggio qui sotto."
        : previewFailed
          ? "Valutazione fallita: la fonte remota non ha risposto correttamente."
          : previewLoading
            ? "Calcolo della valutazione live in corso…"
            : formDirty
              ? "Modifiche non salvate: la valutazione e il diff si riferiscono alla versione salvata."
              : preview.data
                ? "Valutazione calcolata sull'ultimo snapshot valido."
                : "La valutazione parte automaticamente quando lo snapshot è disponibile.";

  const liveEntries = previewHasPlan ? previewEntries(preview.data) : [];
  const evaluationStatus = previewFailed
    ? { text: "VALUTAZIONE FALLITA", tone: "danger" as const }
    : previewBlocked
      ? { text: "PIANO BLOCCATO", tone: "warning" as const }
      : formDirty
        ? { text: "DA SALVARE", tone: "warning" as const }
        : previewReady
          ? { text: "LIVE VALUTATA", tone: "success" as const }
          : previewLoading
            ? { text: "IN VALUTAZIONE", tone: "warning" as const }
            : { text: "NON VALUTATA", tone: "neutral" as const };
  const evaluationEyebrow = previewFailed
    ? "Valutazione non disponibile"
    : formDirty
      ? "Modifiche non salvate"
      : "Valutazione live";
  const evaluationPanelTone =
    evaluationStatus.tone === "success"
      ? "border-success/40 bg-success-soft/30 ring-emerald"
      : evaluationStatus.tone === "warning"
        ? "border-warning/40 bg-warning-soft/30 ring-amber"
        : evaluationStatus.tone === "danger"
          ? "border-danger/40 bg-danger-soft/30"
          : "border-line bg-surface-inset";
  const evaluationNumberTone =
    evaluationStatus.tone === "success"
      ? "text-success"
      : evaluationStatus.tone === "warning"
        ? "text-warning"
        : evaluationStatus.tone === "danger"
          ? "text-danger"
          : "text-ink-muted";
  const bindingTone =
    matchingBinding && !matchingBinding.enabled
      ? { label: "In pausa", tone: "neutral" as const }
      : previewFailed
        ? { label: "Valutazione fallita", tone: "danger" as const }
        : formDirty
          ? { label: "Modifiche da salvare", tone: "warning" as const }
          : previewBlocked
            ? { label: "Piano bloccato", tone: "warning" as const }
            : !preview.data
              ? { label: "Non valutato", tone: "neutral" as const }
              : (previewCounts?.to_add ?? 0) + (previewCounts?.to_remove ?? 0) > 0
                ? { label: "Modifiche locali in sospeso", tone: "warning" as const }
                : { label: "Sincronizzato", tone: "success" as const };
  const applyGuard = !matchingBinding?.enabled
    ? "Binding in pausa: abilitalo dopo un dry-run riuscito."
    : formDirty
      ? "Salva le modifiche prima di sincronizzare: il piano usa la versione salvata."
      : previewFailed
        ? "Anteprima fallita: correggi la fonte remota o riprova."
        : null;

  const runBinding = async (dryRun: boolean) => {
    if (!matchingBinding) return;
    if (!dryRun) {
      const confirmed = window.confirm(
        "Sincronizzare il piano sulla lista MDBList? Le modifiche verranno applicate alla lista remota.",
      );
      if (!confirmed) return;
    }
    try {
      const result = await startRun.mutateAsync({ bindingId: matchingBinding.id, dryRun });
      navigate(`/app/runs/${result.run_id}`);
    } catch {
      // L'errore è mostrato sotto la card.
    }
  };

  return (
    <>
      <PageHeader
        eyebrow={isEdit ? "Collezioni dinamiche" : "Nuova regola"}
        title={isEdit ? name || "Regola di generazione dinamica" : "Nuova collezione dinamica"}
        description="Regola, valutazione e target MDBList nello stesso workspace: l'anteprima del diff usa l'ultima versione salvata della regola."
        actions={
          <>
            <Link
              to="/app/collections"
              className="inline-flex min-h-10 items-center rounded-lg border border-line bg-surface-elevated px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
            >
              Annulla
            </Link>
          </>
        }
      />

      {create.isError ? <div className="mb-4"><ErrorState error={create.error} /></div> : null}
      {update.isError ? <div className="mb-4"><ErrorState error={update.error} /></div> : null}
      {formError ? <div className="mb-4"><InlineNotice tone="danger">{formError}</InlineNotice></div> : null}
      {isStatic ? (
        <div className="mb-4">
          <InlineNotice tone="info">
            I titoli di una collezione statica si gestiscono dalla pagina della collezione (aggiungi,
            rimuovi, riordina).{isEdit && collectionId ? (
              <>
                {" "}
                <Link className="font-medium text-accent underline" to={`/app/collections/${collectionId}`}>
                  Apri gli elementi
                </Link>
              </>
            ) : null}
          </InlineNotice>
        </div>
      ) : null}

      <div
        data-testid="collection-builder"
        className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]"
      >
        {/* ------------------------------ colonna sinistra ------------------------------ */}
        <div className="space-y-5">
          <Card className="overflow-hidden p-0">
            <div className="border-b border-line bg-surface-elevated/40 px-5 py-4">
              <h2 className="text-lg font-semibold tracking-tight text-ink">
                Regola di Generazione Dinamica
                <span className="ml-1.5 text-sm font-normal text-ink-muted">(Query Builder)</span>
              </h2>
              <p className="mt-1 text-xs text-ink-muted">
                Costruisci criteri di inclusione automatica per la collezione.
              </p>
            </div>

            <div className="space-y-6 p-5">
              <section>
                <SectionLabel as="h3" className="mb-3">
                  Sorgenti &amp; Provider
                </SectionLabel>
                <div
                  role="radiogroup"
                  aria-label="Fonte della collezione"
                  className="grid gap-2 sm:grid-cols-2"
                >
                  {SOURCE_OPTIONS.map((option) => {
                    const selected = sourceKey === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={isEdit}
                        data-testid={`builder-source-${option.value}`}
                        title={option.description}
                        onClick={() => {
                          setSourceTouched(true);
                          setSourceKey(option.value);
                          setProviderId("");
                          setKind(
                            option.value === "combined"
                              ? "CUSTOM_FILTER"
                              : option.value === "static"
                                ? "STATIC"
                                : "CATALOG",
                          );
                          setGenreIds([]);
                          setExcludeGenreIds([]);
                          setSourceCollectionId("");
                          setSourceCollectionIds([]);
                          setSharedSnapshotId("");
                          setMonetization("FLATRATE");
                        }}
                        className={`flex min-h-14 items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                          selected
                            ? "border-accent/60 bg-accent-soft text-accent-on-soft ring-1 ring-accent/40"
                            : "border-line bg-surface-inset text-ink hover:border-line-strong"
                        }`}
                      >
                        <span className="text-sm font-semibold">{option.label}</span>
                        {defaultSource === option.value && !isEdit ? (
                          <span className="ml-auto rounded-full border border-accent/40 bg-surface px-1.5 py-0.5 text-[0.58rem] font-semibold uppercase tracking-wide text-accent">
                            default
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {isEdit ? (
                  <p className="mt-1 text-xs text-ink-muted">
                    La fonte di una collezione esistente non è modificabile.
                  </p>
                ) : null}

                {isJustWatch ? (
                  <div className="mt-3">
                    <InlineNotice tone="info">
                      JustWatch è un aggregatore: niente date di aggiunta, niente Sync MDBList
                      automatica. {justWatchBindingNotice()}
                    </InlineNotice>
                  </div>
                ) : null}
                {isCombined ? (
                  <div className="mt-3">
                    <InlineNotice tone="info">
                      La combinata locale usa solo snapshot già acquisiti: nessuna chiamata
                      aggiuntiva a JustWatch o TMDb.
                    </InlineNotice>
                  </div>
                ) : null}

                {!isStatic ? (
                  <div className="mt-4">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <SectionLabel className="mr-1">Provider</SectionLabel>
                      {selectedProvider ? (
                        <Chip
                          testId="builder-provider-chip"
                          removeLabel={`Rimuovi ${selectedProvider.name}`}
                          onRemove={() => {
                            setProviderId("");
                            setSourceCollectionId("");
                            setSharedSnapshotId("");
                          }}
                        >
                          {selectedProvider.name}
                        </Chip>
                      ) : sourceCollectionIds.length > 0 ? (
                        selectedSources.map((item) => (
                          <Chip
                            key={item.id}
                            removeLabel={`Rimuovi ${item.name}`}
                            onRemove={() =>
                              setSourceCollectionIds((current) =>
                                current.filter((value) => value !== item.id),
                              )
                            }
                          >
                            {collectionProviderName(item)} · {item.name}
                          </Chip>
                        ))
                      ) : (
                        <span className="text-xs text-ink-faint">Nessun provider selezionato</span>
                      )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field
                        id="collection-provider"
                        label={selectedProvider ? "Aggiungi provider" : "Provider"}
                        hint={sourceNotice}
                      >
                        <Select
                          id="collection-provider"
                          value={providerId}
                          disabled={isEdit || (!isJustWatch && !isCombined && kind === "CUSTOM_FILTER")}
                          onChange={(event) => {
                            setProviderId(event.target.value);
                            setSourceCollectionId("");
                            setSourceCollectionIds([]);
                            setSharedSnapshotId("");
                            setMonetization("FLATRATE");
                          }}
                        >
                          <option value="">Seleziona…</option>
                          {providerOptions.map((provider) => (
                            <option key={provider.id} value={provider.id}>
                              {provider.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field id="collection-kind" label="Tipo di regola">
                        <Select
                          id="collection-kind"
                          value={kind}
                          disabled={isEdit}
                          onChange={(event) => setKind(event.target.value as CollectionKind)}
                        >
                          {isCombined ? (
                            <option value="CUSTOM_FILTER">Combinata locale (JustWatch + TMDb)</option>
                          ) : isJustWatch ? (
                            <>
                              <option value="CATALOG">Catalogo</option>
                              <option value="RECENTLY_ADDED">Novità</option>
                              <option value="UPCOMING">In arrivo</option>
                              <option value="CHART">Classifica</option>
                            </>
                          ) : (
                            <>
                              <option value="CATALOG">Catalogo / genere</option>
                              <option value="RECENTLY_ADDED">Appena rilevati (storico)</option>
                              <option value="CUSTOM_FILTER">Combinata multi-provider</option>
                            </>
                          )}
                        </Select>
                      </Field>
                      <Field
                        id="collection-country"
                        label="Paese"
                        hint={isEdit ? "Ereditato dalla collezione." : undefined}
                      >
                        {isEdit ? (
                          <div className="flex min-h-10 items-center rounded-lg border border-line bg-surface-inset px-3 text-sm text-ink">
                            {collection.data?.country_code ?? "—"} ·{" "}
                            {countryName(collection.data?.country_code ?? country)}
                          </div>
                        ) : (
                          <CountrySelect
                            id="collection-country"
                            value={country}
                            onChange={setCountry}
                          />
                        )}
                      </Field>
                      <div className="space-y-1.5">
                        <p className="text-sm font-medium text-ink">Tipo</p>
                        <div className="flex flex-wrap gap-2">
                          <ToggleChip
                            pressed={false}
                            disabled
                            title="Una collezione ha un solo tipo media: Film o Serie TV."
                            onClick={() => undefined}
                          >
                            Tutti
                          </ToggleChip>
                          <ToggleChip
                            testId="media-type-MOVIE"
                            pressed={mediaType === "MOVIE"}
                            disabled={isEdit || lockMovie}
                            title={lockMovie ? "Il provider selezionato copre solo le serie TV" : undefined}
                            onClick={() => {
                              setMediaType("MOVIE");
                              setGenreIds([]);
                              setExcludeGenreIds([]);
                              setSourceCollectionId("");
                              setSourceCollectionIds([]);
                              setSharedSnapshotId("");
                            }}
                          >
                            Film
                          </ToggleChip>
                          <ToggleChip
                            testId="media-type-SHOW"
                            pressed={mediaType === "SHOW"}
                            disabled={isEdit || lockShow}
                            title={lockShow ? "Il provider selezionato copre solo i film" : undefined}
                            onClick={() => {
                              setMediaType("SHOW");
                              setGenreIds([]);
                              setExcludeGenreIds([]);
                              setSourceCollectionId("");
                              setSourceCollectionIds([]);
                              setSharedSnapshotId("");
                            }}
                          >
                            Serie TV
                          </ToggleChip>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </section>

              {!isStatic ? (
                <section>
                  <SectionLabel as="h3" className="mb-2">
                    Criteri di Filtraggio &amp; Metadati
                  </SectionLabel>
                  <div className="inner-panel px-4">
                    {sourceKey === "tmdb" && kind === "CUSTOM_FILTER" ? (
                      <>
                        <CriteriaRow label="Anno di uscita" hint="Intervallo inclusivo.">
                          <Input
                            id="local-year-from"
                            type="number"
                            aria-label="Anno di uscita minimo"
                            placeholder="Da"
                            value={yearFrom}
                            onChange={(event) => setYearFrom(event.target.value)}
                            className="max-w-28"
                          />
                          <span className="text-xs text-ink-faint">→</span>
                          <Input
                            id="local-year-to"
                            type="number"
                            aria-label="Anno di uscita massimo"
                            placeholder="A"
                            value={yearTo}
                            onChange={(event) => setYearTo(event.target.value)}
                            className="max-w-28"
                          />
                        </CriteriaRow>
                        <CriteriaRow label="Voto medio" hint="TMDb, non IMDb.">
                          <RangeSlider
                            label="Voto medio minimo"
                            min={0}
                            max={10}
                            step={0.1}
                            value={Number(minVoteAverage) || 0}
                            onChange={(value) => setMinVoteAverage(String(value))}
                          />
                          <Input
                            id="local-vote-average"
                            type="number"
                            min={0}
                            max={10}
                            step="0.1"
                            aria-label="Voto medio minimo (valore)"
                            value={minVoteAverage}
                            onChange={(event) => setMinVoteAverage(event.target.value)}
                            className="max-w-24"
                          />
                          <span className="rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-[0.7rem] font-semibold tabular-nums text-accent-on-soft">
                            {minVoteAverage || "—"} / 10
                          </span>
                          <Input
                            id="local-vote-count"
                            type="number"
                            min={0}
                            aria-label="Numero minimo di voti"
                            placeholder="Voti minimi"
                            value={minVoteCount}
                            onChange={(event) => setMinVoteCount(event.target.value)}
                            className="max-w-28"
                          />
                        </CriteriaRow>
                        <CriteriaRow
                          label="Stato visione"
                          hint="MdbUP non traccia i titoli già visti."
                        >
                          <span className="text-xs text-ink-muted">
                            Escludi già visti (non disponibile)
                          </span>
                          <Switch checked={false} disabled label="Escludi già visti" />
                        </CriteriaRow>
                        <CriteriaRow label="Certificazione & Lingua" hint="Certificazione non modellata.">
                          <span className="text-xs text-ink-muted">Certificazione: non disponibile</span>
                          <Input
                            id="local-language"
                            value={originalLanguage}
                            onChange={(event) => setOriginalLanguage(event.target.value)}
                            aria-label="Lingua originale (codice ISO)"
                            placeholder="Lingua originale, es. it"
                            className="max-w-40"
                          />
                        </CriteriaRow>
                        <CriteriaRow label="Ordinamento" hint="Applicato dopo i filtri locali.">
                          <Select
                            id="local-sort"
                            value={localSortBy}
                            onChange={(event) => setLocalSortBy(event.target.value)}
                            className="max-w-64"
                          >
                            {SORT_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </Select>
                        </CriteriaRow>
                      </>
                    ) : sourceKey === "tmdb" && kind === "RECENTLY_ADDED" ? (
                      <>
                        <CriteriaRow label="Collezione baseline" hint="Catalogo completo dello stesso provider.">
                          <Select
                            id="collection-source"
                            value={sourceCollectionId}
                            onChange={(event) => setSourceCollectionId(event.target.value)}
                            className="max-w-72"
                          >
                            <option value="">Seleziona…</option>
                            {fullCatalogs.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </Select>
                        </CriteriaRow>
                        <CriteriaRow label="Finestra" hint="Titoli con first_seen_at successivo alla baseline.">
                          <Input
                            id="collection-window"
                            type="number"
                            min={1}
                            max={90}
                            aria-label="Finestra in giorni"
                            value={windowDays}
                            onChange={(event) => setWindowDays(event.target.value)}
                            className="max-w-24"
                          />
                          {[7, 14, 30, 60].map((days) => (
                            <ToggleChip
                              key={days}
                              pressed={windowDays === String(days)}
                              onClick={() => setWindowDays(String(days))}
                            >
                              {days} giorni
                            </ToggleChip>
                          ))}
                        </CriteriaRow>
                      </>
                    ) : isJustWatch ? (
                      <div className="py-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-[0.78rem] font-medium text-ink">Categorie JustWatch</p>
                            <p className="text-[0.68rem] text-ink-muted">
                              Lette dalla fonte, si applicano solo al catalogo. Nessuna selezione =
                              intero catalogo.
                            </p>
                          </div>
                          {jwGenres.length > 0 ? (
                            <StatusPill
                              label={`${formatNumber(jwGenres.length)} categorie`}
                              tone="info"
                            />
                          ) : null}
                        </div>
                        {kind !== "CATALOG" ? (
                          <InlineNotice tone="info">
                            Le categorie si applicano solo alle collezioni di catalogo: per novità,
                            in arrivo e classifiche la fonte non le accetta.
                          </InlineNotice>
                        ) : justwatchGenres.isError ? (
                          <InlineNotice tone="warning">
                            Categorie JustWatch non disponibili in questo momento: puoi salvare senza
                            categorie e riprovare più tardi.
                          </InlineNotice>
                        ) : (
                          <>
                            <div className="relative mb-3">
                              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">
                                <IconSearch />
                              </span>
                              <Input
                                value={jwGenreQuery}
                                onChange={(event) => setJwGenreQuery(event.target.value)}
                                placeholder="Cerca una categoria…"
                                aria-label="Cerca una categoria JustWatch"
                                className="pl-9"
                              />
                            </div>
                            {justwatchGenres.isPending ? (
                              <p className="text-xs text-ink-muted">Caricamento categorie…</p>
                            ) : null}
                            <div className="flex flex-wrap gap-2">
                              {(justwatchGenres.data?.items ?? [])
                                .filter((genre) =>
                                  jwGenreQuery.trim()
                                    ? genre.name.toLowerCase().includes(jwGenreQuery.trim().toLowerCase())
                                    : true,
                                )
                                .map((genre) => (
                                  <ToggleChip
                                    key={genre.short_name}
                                    testId={`jw-genre-${genre.short_name}`}
                                    pressed={jwGenres.includes(genre.short_name)}
                                    onClick={() =>
                                      setJwGenres((current) =>
                                        current.includes(genre.short_name)
                                          ? current.filter((value) => value !== genre.short_name)
                                          : [...current, genre.short_name],
                                      )
                                    }
                                  >
                                    {genre.name}
                                  </ToggleChip>
                                ))}
                            </div>
                          </>
                        )}
                      </div>
                    ) : isCombined ? (
                      <div className="space-y-4 py-3">
                        <div>
                          <p className="mb-1.5 text-[0.78rem] font-medium text-ink">Modalità</p>
                          <div className="flex flex-wrap gap-2">
                            {COMBINE_MODE_OPTIONS.map((option) => (
                              <ToggleChip
                                key={option.value}
                                testId={`combine-mode-${option.value}`}
                                pressed={combineMode === option.value}
                                onClick={() => setCombineMode(option.value)}
                              >
                                {option.label}
                              </ToggleChip>
                            ))}
                          </div>
                        </div>
                        <div>
                          <p className="mb-1 text-[0.78rem] font-medium text-ink">
                            Collezioni sorgente (JustWatch + TMDb)
                          </p>
                          <p className="mb-2 text-[0.68rem] text-ink-faint">
                            Servono almeno una collezione JustWatch e una TMDb. Lo stato mostra
                            l&apos;ultimo snapshot valido disponibile.
                          </p>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {sourceCollectionOptions.map((item) => {
                              const snapshot = item.last_valid_snapshot ?? item.latest_snapshot;
                              return (
                                <ToggleChip
                                  key={item.id}
                                  testId={`source-collection-${item.id}`}
                                  pressed={sourceCollectionIds.includes(item.id)}
                                  onClick={() =>
                                    setSourceCollectionIds((current) =>
                                      current.includes(item.id)
                                        ? current.filter((value) => value !== item.id)
                                        : [...current, item.id],
                                    )
                                  }
                                  className="justify-between"
                                >
                                  <span className="flex items-center gap-1.5">
                                    <IconLayers />
                                    {item.name} ({collectionProviderName(item)})
                                  </span>
                                  {snapshot ? (
                                    <SnapshotStatusPill status={snapshot.status} />
                                  ) : (
                                    <span className="text-ink-faint">Nessuno snapshot</span>
                                  )}
                                </ToggleChip>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="py-3">
                        <p className="text-xs text-ink-muted">
                          Nessun criterio locale per questa regola: la fonte decide il catalogo.
                          {sourceKey === "tmdb" && kind === "CATALOG"
                            ? " Aggiungi generi e monetizzazione qui sotto."
                            : ""}
                        </p>
                      </div>
                    )}
                  </div>

                  {sourceKey === "tmdb" ? (
                    <div className="mt-5">
                      <SectionLabel as="h3" className="mb-2">
                        Generi TMDb
                      </SectionLabel>
                      <div className="inner-panel p-4">
                        <div className="relative mb-3">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">
                            <IconSearch />
                          </span>
                          <Input
                            value={genreQuery}
                            onChange={(event) => setGenreQuery(event.target.value)}
                            placeholder="Cerca un genere…"
                            aria-label="Cerca un genere TMDb"
                            className="pl-9"
                          />
                        </div>
                        {genres.isPending ? (
                          <p className="text-xs text-ink-muted">Caricamento generi…</p>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          {visibleGenres.map((genre) => (
                            <ToggleChip
                              key={genre.id}
                              testId={`genre-${genre.id}`}
                              pressed={genreIds.includes(genre.id)}
                              onClick={() =>
                                setGenreIds((current) =>
                                  current.includes(genre.id)
                                    ? current.filter((value) => value !== genre.id)
                                    : [...current, genre.id],
                                )
                              }
                            >
                              {genre.name}
                            </ToggleChip>
                          ))}
                        </div>
                        <p className="mt-3 text-[0.68rem] text-ink-muted">
                          Nessuna selezione = catalogo completo del provider.
                          {genreIds.length > 0 ? ` ${formatNumber(genreIds.length)} generi inclusi.` : ""}
                        </p>

                        {kind === "CUSTOM_FILTER" ? (
                          <div className="mt-4 border-t border-line pt-4">
                            <p className="mb-1 text-[0.78rem] font-medium text-ink">
                              Generi da escludere
                            </p>
                            <p className="mb-2 text-[0.68rem] text-ink-faint">
                              Applicati dopo l&apos;unione degli snapshot delle collezioni sorgente.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {visibleGenres.map((genre) => (
                                <ToggleChip
                                  key={`exclude-${genre.id}`}
                                  testId={`exclude-genre-${genre.id}`}
                                  pressed={excludeGenreIds.includes(genre.id)}
                                  onClick={() =>
                                    setExcludeGenreIds((current) =>
                                      current.includes(genre.id)
                                        ? current.filter((value) => value !== genre.id)
                                        : [...current, genre.id],
                                    )
                                  }
                                >
                                  {genre.name}
                                </ToggleChip>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {sourceKey === "tmdb" ? (
                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                      <div>
                        <SectionLabel as="h3" className="mb-2">
                          Disponibilità
                        </SectionLabel>
                        <div className="inner-panel flex flex-wrap gap-2 p-3">
                          {MONETIZATION_OPTIONS.map((option) => (
                            <ToggleChip
                              key={option.value}
                              testId={`offer-${option.value}`}
                              pressed={monetization === option.value}
                              onClick={() => setMonetization(option.value as OfferType)}
                            >
                              {option.label}
                            </ToggleChip>
                          ))}
                        </div>
                      </div>
                      {kind === "CUSTOM_FILTER" ? (
                        <div>
                          <SectionLabel as="h3" className="mb-2">
                            Collezioni sorgente (unione)
                          </SectionLabel>
                          <div className="inner-panel flex max-h-40 flex-wrap gap-2 overflow-y-auto p-3">
                            {(collections.data ?? [])
                              .filter((item) => item.id !== collectionId)
                              .map((item) => (
                                <ToggleChip
                                  key={item.id}
                                  testId={`source-collection-${item.id}`}
                                  pressed={sourceCollectionIds.includes(item.id)}
                                  onClick={() =>
                                    setSourceCollectionIds((current) =>
                                      current.includes(item.id)
                                        ? current.filter((value) => value !== item.id)
                                        : [...current, item.id],
                                    )
                                  }
                                >
                                  <IconLayers />
                                  {item.name} ({collectionProviderName(item)})
                                </ToggleChip>
                              ))}
                          </div>
                        </div>
                      ) : kind === "CATALOG" ? (
                        <div>
                          <SectionLabel as="h3" className="mb-2">
                            Snapshot condiviso (opzionale)
                          </SectionLabel>
                          <div className="inner-panel p-3">
                            <Select
                              id="collection-shared"
                              value={sharedSnapshotId}
                              onChange={(event) => setSharedSnapshotId(event.target.value)}
                              aria-label="Snapshot condiviso"
                            >
                              <option value="">Nessuno (acquisisci da TMDb)</option>
                              {fullCatalogs.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                </option>
                              ))}
                            </Select>
                            <p className="mt-2 text-[0.68rem] text-ink-muted">
                              Riusa uno snapshot catalogo completo per evitare chiamate TMDb
                              ridondanti.
                            </p>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              ) : null}

              <section>
                <SectionLabel as="h3" className="mb-3">
                  Valutazione Live
                </SectionLabel>
                <div className={`relative overflow-hidden rounded-xl border p-4 ${evaluationPanelTone}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div role="status" aria-live="polite" aria-atomic="true">
                      <p className="text-[0.7rem] font-medium uppercase tracking-[0.12em] text-ink-muted">
                        {evaluationEyebrow}
                      </p>
                      <div className="mt-2 flex flex-wrap items-baseline gap-2">
                        <span
                          data-testid="live-eval-count"
                          className={`text-[2rem] font-semibold leading-none tabular-nums ${evaluationNumberTone}`}
                        >
                          {liveCount != null ? formatNumber(liveCount) : "—"}
                        </span>
                        <span className="text-sm font-medium text-ink">titoli corrispondenti</span>
                        <EvaluationStatus text={evaluationStatus.text} tone={evaluationStatus.tone} />
                      </div>
                      <p className="mt-2 max-w-md text-xs text-ink-muted">{evaluationMessage}</p>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        data-testid="live-preview-results"
                        disabled={!previewHasPlan}
                        onClick={() => setPreviewDrawerOpen(true)}
                      >
                        Anteprima Risultati
                        {liveCount != null ? ` (${formatNumber(liveCount)})` : ""}
                      </Button>
                      {isEdit ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          busy={createPreview.isPending}
                          disabled={formDirty}
                          title={
                            formDirty
                              ? "Salva le modifiche per rivalutare la regola."
                              : "Ricalcola la valutazione dell'ultima versione salvata."
                          }
                          onClick={() => {
                            startedFor.current = null;
                            runEvaluation();
                          }}
                        >
                          Rivaluta
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  {createPreview.isError ? (
                    <div className="mt-3">
                      <ErrorState error={createPreview.error} />
                    </div>
                  ) : null}
                  {preview.isError ? (
                    <div className="mt-3">
                      <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />
                    </div>
                  ) : null}
                  {preview.data?.state === "BLOCKED" ? (
                    <div className="mt-3">
                      <InlineNotice tone="warning">
                        Il piano è bloccato: {preview.data.blocked?.reason ?? "soglia superata"}.
                        Serve una revisione manuale prima della sync.
                      </InlineNotice>
                    </div>
                  ) : null}
                  {previewFailed ? (
                    <div className="mt-3">
                      <InlineNotice tone="warning">
                        Anteprima fallita: la fonte remota non ha risposto correttamente.
                      </InlineNotice>
                    </div>
                  ) : null}
                  {!isEdit ? (
                    <p className="mt-3 text-[0.68rem] text-ink-faint">
                      Consiglio: salva la regola, poi torna qui per il diff sul target MDBList.
                    </p>
                  ) : null}
                </div>
              </section>
            </div>
          </Card>

          <Card>
            <SectionLabel as="h3" className="mb-3">
              Identità della collezione
            </SectionLabel>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="collection-name" label="Nome">
                <Input id="collection-name" value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field id="collection-slug" label="Slug" hint="Solo minuscole, numeri e trattini.">
                <Input
                  id="collection-slug"
                  value={slug}
                  disabled={isEdit}
                  onChange={(event) => setSlug(event.target.value)}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field id="collection-description" label="Descrizione (facoltativa)">
                  <Textarea
                    id="collection-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    rows={2}
                  />
                </Field>
              </div>
            </div>
            <div className="mt-4 border-t border-line pt-4">
              <Checkbox
                id="collection-active"
                label="Collezione attiva"
                checked={isActive}
                onChange={(event) => setIsActive(event.target.checked)}
              />
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                onClick={onSubmit}
                busy={create.isPending || update.isPending}
                data-testid="collection-submit"
              >
                {isEdit ? "Salva modifiche" : "Crea collezione"}
              </Button>
              <Button variant="secondary" onClick={() => navigate("/app/collections")}>
                Annulla
              </Button>
            </div>
          </Card>
        </div>

        {/* ------------------------------ colonna destra ------------------------------ */}
        <aside className="space-y-5 xl:sticky xl:top-20 xl:self-start">
          <Card>
            <SectionLabel as="h3" className="mb-3">
              Target Binding MDBList
            </SectionLabel>
            {matchingBinding ? (
              <>
                <div className="inner-panel p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-ink">
                        {matchingBinding.target?.name ?? "Lista MDBList"}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-[0.7rem] text-ink-muted">
                        <span className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[0.65rem]">
                          #{matchingBinding.target?.remote_list_id ?? "—"}
                        </span>
                        <StatusPill label={bindingTone.label} tone={bindingTone.tone} />
                      </p>
                    </div>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-accent/30 bg-accent-soft text-accent-on-soft">
                      <IconLayers />
                    </span>
                  </div>
                  <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[0.7rem] text-ink-muted">
                    <span className="tabular-nums">
                      {formatNumber(matchingBinding.target?.item_count ?? 0)} elementi
                    </span>
                    <span>·</span>
                    <span>
                      {formatNumber(
                        collection.data?.is_multi_provider
                          ? (collection.data.provider_names?.length ?? 1)
                          : collection.data?.provider_id
                            ? 1
                            : 0,
                      )}{" "}
                      {(collection.data?.is_multi_provider
                        ? (collection.data.provider_names?.length ?? 1)
                        : collection.data?.provider_id
                          ? 1
                          : 0) === 1
                        ? "sorgente"
                        : "sorgenti"}
                    </span>
                    <span>·</span>
                    <span>Sincronizzazione {bindingScheduleLabel(matchingBinding)}</span>
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    busy={startRun.isPending}
                    disabled={!matchingBinding.enabled || Boolean(applyGuard)}
                    title={applyGuard ?? "Forza una sincronizzazione reale sulla lista MDBList."}
                    onClick={() => void runBinding(false)}
                  >
                    Forza Sincronizzazione Now
                  </Button>
                  <Link
                    to={`/app/bindings/${matchingBinding.id}/edit`}
                    className="inline-flex min-h-9 items-center rounded-lg border border-line bg-surface-elevated px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                  >
                    Configura Binding
                  </Link>
                </div>
                {startRun.isError ? (
                  <div className="mt-3">
                    <ErrorState error={startRun.error} />
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="rounded-xl border border-dashed border-line-strong bg-surface-inset p-4">
                  <p className="text-sm font-medium text-ink">Nessun binding MDBList</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Collega questa regola a una lista per vedere il diff e sincronizzare.
                    {isEdit ? "" : " Crea prima la collezione."}
                  </p>
                </div>
                {isEdit ? (
                  <Link
                    to="/app/bindings/new"
                    className="mt-3 inline-flex min-h-9 items-center rounded-lg cta-blue px-3 text-xs font-semibold"
                  >
                    Crea binding MDBList
                  </Link>
                ) : null}
              </>
            )}
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <SectionLabel as="h3">Anteprima Dry-Run &amp; Diff</SectionLabel>
                <p className="mt-1 text-xs text-ink-muted">
                  {matchingBinding
                    ? "Confronta la regola con la lista remota, senza scrivere nulla."
                    : "Anteprima source-only: mostra i titoli della regola senza target MDBList."}
                </p>
              </div>
              {preview.data ? (
                <StatusPill
                  label={previewStateLabel(preview.data.state)}
                  tone={previewStateTone(preview.data.state)}
                  code={preview.data.state}
                />
              ) : null}
            </div>

            {previewFailed ? (
              <div className="rounded-lg border border-dashed border-line-strong bg-surface-inset px-3 py-4">
                <InlineNotice tone="warning">
                  Anteprima fallita: la fonte remota non ha risposto correttamente.
                </InlineNotice>
              </div>
            ) : previewCounts ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-success/30 bg-success-soft/40 px-2.5 py-2">
                    <p data-testid="workspace-diff-to-add" className="text-xl font-semibold leading-none tabular-nums text-success">
                      +{formatNumber(previewCounts.to_add)}
                    </p>
                    <p className="mt-1 text-[0.62rem] font-medium uppercase tracking-wide text-success/90">
                      Da aggiungere
                    </p>
                  </div>
                  <div className="rounded-lg border border-danger/30 bg-danger-soft/40 px-2.5 py-2">
                    <p data-testid="workspace-diff-to-remove" className="text-xl font-semibold leading-none tabular-nums text-danger">
                      −{formatNumber(previewCounts.to_remove)}
                    </p>
                    <p className="mt-1 text-[0.62rem] font-medium uppercase tracking-wide text-danger">
                      Da rimuovere
                    </p>
                  </div>
                  <div className="rounded-lg border border-line bg-surface-inset px-2.5 py-2">
                    <p className="text-xl font-semibold leading-none tabular-nums text-ink">
                      {formatNumber(previewCounts.unchanged)}
                    </p>
                    <p className="mt-1 text-[0.62rem] font-medium uppercase tracking-wide text-ink-muted">
                      Invariati
                    </p>
                  </div>
                </div>

                <div className="mt-3">
                  <p className="mb-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-ink-faint">
                    Cambi rilevati
                  </p>
                  {liveEntries.length === 0 ? (
                    <p className="rounded-lg border border-line bg-surface-inset px-3 py-2 text-xs text-ink-muted">
                      {previewReady
                        ? "Nessun cambiamento: la lista è allineata alla regola."
                        : previewBlocked
                          ? "Piano bloccato: serve una revisione manuale prima della sync."
                          : "Nessun titolo nel piano corrente."}
                    </p>
                  ) : (
                    <ul className="max-h-56 space-y-1 overflow-y-auto pr-1" data-testid="workspace-diff-list">
                      {liveEntries.slice(0, 8).map(({ direction, entry }) => (
                        <PreviewEntryRow
                          key={`${direction}-${entry.label}`}
                          entry={entry}
                          direction={direction}
                          snapshotByKey={snapshotByKey}
                        />
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-[0.66rem] text-ink-faint">
                    Motivazione: presente nella regola e assente su MDBList (aggiunte); assente
                    dalla regola attuale (rimozioni). Il dettaglio completo è nel pannello diff.
                  </p>
                </div>
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-line-strong bg-surface-inset px-3 py-4 text-xs text-ink-muted">
                {!isEdit
                  ? "Crea la collezione e collega un binding per calcolare il diff."
                  : !snapshotAvailable
                    ? "Serve uno snapshot valido: acquisiscilo dalla pagina della collezione."
                    : previewLoading
                      ? "Calcolo del piano in corso…"
                      : "Il diff verrà calcolato appena il binding è disponibile."}
              </div>
            )}

            <div className="mt-4 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="workspace-full-dry-run"
                  disabled={!matchingBinding || !snapshotAvailable || formDirty}
                  title={
                    formDirty
                      ? "Salva le modifiche prima di eseguire il dry-run: il run usa la versione salvata."
                      : undefined
                  }
                  busy={startRun.isPending}
                  onClick={() => void runBinding(true)}
                >
                  Esegui Dry-Run Completo
                </Button>
                <Checkbox
                  id="sync-notification"
                  className="mt-0"
                  label="Invia notifica di sync completato"
                  checked
                  readOnly
                  disabled
                />
                {matchingBinding ? (
                  <Button
                    variant="success"
                    size="sm"
                    className="sm:ml-auto"
                    data-testid="workspace-apply-sync"
                    disabled={!matchingBinding.enabled || Boolean(applyGuard)}
                    title={applyGuard ?? "Applica il piano e sincronizza la lista MDBList."}
                    busy={startRun.isPending}
                    onClick={() => void runBinding(false)}
                  >
                    Applica &amp; Sincronizza su MDBList
                  </Button>
                ) : null}
              </div>
              <p className="mt-2 text-[0.66rem] text-ink-faint">
                Le notifiche seguono i canali configurati in Impostazioni → Notifiche. Il
                checkbox è informativo finché non esiste un canale.
              </p>
              {startRun.isError && matchingBinding ? (
                <div className="mt-3">
                  <ErrorState error={startRun.error} />
                </div>
              ) : null}
            </div>
          </Card>

          <Card className="p-4" testId="collection-criteria-preview">
            <div className="flex items-center gap-2">
              <span className="text-accent">
                <IconFilter />
              </span>
              <h2 className="text-sm font-semibold text-ink">Riepilogo regola</h2>
            </div>
            <div className="mt-3 rounded-lg border border-line bg-surface-inset p-3">
              <p className="mb-1 text-[0.66rem] font-medium uppercase tracking-wide text-ink-muted">
                Badge di provenienza (anteprima)
              </p>
              <CollectionSourceBadge
                label={builderProvenanceLabel(sourceKey, kind)}
                tone={isCombined ? "info" : isJustWatch ? "warning" : "info"}
              />
            </div>
            <dl className="mt-2">
              <PreviewRow
                label="Fonte"
                value={
                  isStatic
                    ? "Collezione statica"
                    : isCombined
                      ? "Combinata locale"
                      : isJustWatch
                        ? "JustWatch"
                        : "TMDb"
                }
              />
              {!isStatic ? (
                <PreviewRow
                  label="Provider"
                  value={selectedProvider?.name ?? (providerId ? providerId.slice(0, 8) : "—")}
                />
              ) : null}
              <PreviewRow label="Tipo" value={mediaType === "MOVIE" ? "Film" : "Serie TV"} />
              <PreviewRow
                label="Costruzione"
                value={
                  isStatic
                    ? "Statica (curata a mano)"
                    : isCombined
                      ? "Combinata locale (JustWatch + TMDb)"
                      : (isJustWatch ? JUSTWATCH_KIND_LABELS : KIND_LABELS)[kind]
                }
              />
              {sourceKey === "tmdb" ? (
                <PreviewRow
                  label="Monetizzazione"
                  value={
                    MONETIZATION_OPTIONS.find((option) => option.value === monetization)?.label ??
                    monetization
                  }
                />
              ) : null}
              {isJustWatch ? (
                <PreviewRow
                  label="Categorie"
                  value={
                    kind !== "CATALOG"
                      ? "non applicabili a questo tipo"
                      : jwGenres.length === 0
                        ? "Tutte"
                        : jwGenres
                            .map(
                              (short) =>
                                (justwatchGenres.data?.items ?? []).find(
                                  (genre) => genre.short_name === short,
                                )?.name ?? short,
                            )
                            .join(", ")
                  }
                />
              ) : sourceKey === "tmdb" ? (
                <PreviewRow
                  label="Generi inclusi"
                  value={
                    genreIds.length === 0
                      ? "Tutti"
                      : `${formatNumber(genreIds.length)}: ${genreIds
                          .map((id) => genreName.get(id) ?? id)
                          .join(", ")}`
                  }
                />
              ) : null}
              {isCombined ? (
                <>
                  <PreviewRow
                    label="Modalità"
                    value={
                      COMBINE_MODE_OPTIONS.find((option) => option.value === combineMode)?.label ??
                      combineMode
                    }
                  />
                  <PreviewRow
                    label="Sorgenti"
                    value={
                      selectedSources.length === 0
                        ? "Nessuna"
                        : selectedSources.map((item) => item.name).join(" + ")
                    }
                  />
                  {selectedSources.map((item) => {
                    const snapshot = item.last_valid_snapshot ?? item.latest_snapshot;
                    return (
                      <PreviewRow
                        key={item.id}
                        label={item.name}
                        value={
                          snapshot ? (
                            <SnapshotStatusPill status={snapshot.status} />
                          ) : (
                            <span className="text-ink-faint">Nessuno snapshot</span>
                          )
                        }
                      />
                    );
                  })}
                </>
              ) : null}
              {sourceKey === "tmdb" && kind === "CUSTOM_FILTER" ? (
                <>
                  <PreviewRow
                    label="Generi esclusi"
                    value={
                      excludeGenreIds.length === 0
                        ? "Nessuno"
                        : excludeGenreIds.map((id) => genreName.get(id) ?? id).join(", ")
                    }
                  />
                  <PreviewRow
                    label="Sorgenti"
                    value={
                      selectedSources.length === 0
                        ? "Nessuna"
                        : selectedSources.map((item) => item.name).join(" + ")
                    }
                  />
                  <PreviewRow
                    label="Voto / voti"
                    value={`${minVoteAverage || "—"} / ${minVoteCount || "—"}`}
                  />
                  <PreviewRow label="Anni" value={`${yearFrom || "—"} → ${yearTo || "—"}`} />
                  <PreviewRow label="Lingua" value={originalLanguage || "Qualsiasi"} />
                  <PreviewRow
                    label="Ordinamento"
                    value={SORT_OPTIONS.find((option) => option.value === localSortBy)?.label ?? localSortBy}
                  />
                </>
              ) : null}
              {sourceKey === "tmdb" && kind === "RECENTLY_ADDED" ? (
                <>
                  <PreviewRow
                    label="Baseline"
                    value={fullCatalogs.find((item) => item.id === sourceCollectionId)?.name ?? "Da selezionare"}
                  />
                  <PreviewRow label="Finestra" value={`${windowDays} giorni`} />
                </>
              ) : null}
              {sourceKey === "tmdb" && kind === "CATALOG" ? (
                <PreviewRow
                  label="Snapshot condiviso"
                  value={
                    sharedSnapshotId
                      ? (fullCatalogs.find((item) => item.id === sharedSnapshotId)?.name ??
                        sharedSnapshotId.slice(0, 8))
                      : "Nessuno"
                  }
                />
              ) : null}
              <PreviewRow label="Stato" value={isActive ? "Attiva" : "Disattivata"} />
            </dl>

            <div className="mt-4 rounded-lg border border-line bg-surface-inset p-3 text-xs text-ink-muted">
              <p className="flex items-center gap-1 font-medium text-ink">
                Pipeline
                <IconArrowRight />
              </p>
              {isCombined ? (
                <p className="mt-1">
                  Snapshot JustWatch + TMDb → {combineMode === "UNION" ? "unione" : "intersezione"} →
                  lista MDBList. Nessuna chiamata alle fonti.
                </p>
              ) : isJustWatch ? (
                <p className="mt-1">
                  Snapshot JustWatch → preview source-only. Sync MDBList disabilitata di default:
                  dry-run obbligatorio prima del primo run reale.
                </p>
              ) : (
                <p className="mt-1">
                  Snapshot TMDb → filtri locali → lista MDBList. I filtri locali non generano
                  chiamate aggiuntive.
                </p>
              )}
            </div>

            <Button
              className="mt-4 w-full"
              onClick={onSubmit}
              busy={create.isPending || update.isPending}
              data-testid="collection-submit-preview"
            >
              {isEdit ? "Salva modifiche" : "Crea collezione"}
            </Button>
          </Card>
        </aside>
      </div>

      <Drawer
        open={previewDrawerOpen}
        onClose={() => setPreviewDrawerOpen(false)}
        title="Anteprima Risultati"
        description={`Titoli valutati dalla regola · ${
          collection.data?.name ?? "nuova collezione"
        }`}
        width="max-w-2xl"
        testId="live-results-drawer"
        footer={
          <Button variant="secondary" onClick={() => setPreviewDrawerOpen(false)}>
            Chiudi
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <StatusPill
              label={`${formatNumber(preview.data?.counts?.to_add ?? 0)} aggiunte`}
              tone="success"
            />
            <StatusPill
              label={`${formatNumber(preview.data?.counts?.to_remove ?? 0)} rimozioni`}
              tone="danger"
            />
            {preview.data?.snapshot_id ? (
              <span className="font-mono text-[0.66rem] text-ink-faint">
                snapshot {preview.data.snapshot_id.slice(0, 8)}
              </span>
            ) : null}
            {previewListTruncated(preview.data, "to_add") ||
            previewListTruncated(preview.data, "to_remove") ? (
              <p className="w-full text-[0.68rem] text-ink-faint">
                Elenco limitato ai primi 500 titoli per direzione; i conteggi sono completi.
              </p>
            ) : null}
          </div>
          {snapshotLookup.isPending ? (
            <p className="text-xs text-ink-muted">Caricamento titoli e identificativi…</p>
          ) : null}
          {liveEntries.length === 0 ? (
            <p className="text-sm text-ink-muted">Nessun titolo nel piano corrente.</p>
          ) : (
            <ul className="space-y-1.5">
              {liveEntries.map(({ direction, entry }) => (
                <PreviewEntryRow
                  key={`${direction}-${entry.label}`}
                  entry={entry}
                  direction={direction}
                  snapshotByKey={snapshotByKey}
                />
              ))}
            </ul>
          )}
          <p className="text-[0.68rem] text-ink-faint">
            Gli identificativi provengono dal piano di sync (TMDb/IMDb). I titoli arrivano dallo
            snapshot quando disponibili; TVDB compare solo se lo snapshot lo espone.
          </p>
        </div>
      </Drawer>
    </>
  );
}
