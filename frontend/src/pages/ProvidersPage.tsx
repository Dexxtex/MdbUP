import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useBindings, useCollections, useProviderCatalog, useProviders } from "../hooks/queries";
import {
  useCreateProvider,
  useDeleteCollection,
  useDeleteProvider,
} from "../hooks/mutations";
import type {
  Collection,
  Provider,
  ProviderCandidate,
  ProviderCreatePayload,
} from "../api/types";
import { CountrySelect } from "../components/ui/country-select";
import { DataTable, type Column } from "../components/ui/data-table";
import {
  EmptyState,
  ErrorState,
  StaleBanner,
  TableSkeleton,
} from "../components/ui/feedback";
import {
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  ToggleChip,
} from "../components/ui/primitives";
import { StatusPill } from "../components/ui/status-pill";
import { Timestamp } from "../components/ui/time";
import { formatNumber } from "../lib/format";
import { hasJustWatchMapping } from "../lib/justwatch";
import {
  catalogMediaOptions,
  catalogPaymentOptions,
  catalogSourceOptions,
  filterCatalogCandidates,
  type CatalogMediaKind,
} from "../lib/provider-catalog-filter";
import { IconBuilding, IconGrid, IconLayers, IconTrash } from "../components/ui/icons";
import { ProviderMatrix } from "../components/providers/provider-matrix";
import { useCountry } from "../app/country-context";
import { withCountry } from "../lib/country-url";
import { ProviderCatalogPicker } from "../components/providers/provider-catalog-picker";
import { TvdbCompanySelect } from "../components/providers/tvdb-company-select";
import { ProviderSuggest } from "../components/providers/provider-suggest";

/** Provider italiani noti: le chip compaiono solo se il backend li espone. */
const KNOWN_PROVIDERS = [
  "Netflix",
  "Prime Video",
  "Disney+",
  "Apple TV+",
  "NOW",
  "Mediaset Infinity",
  "RaiPlay",
];

/** Etichette dei contenuti del selettore, per chiave del filtro catalogo. */
const MEDIA_LABELS = { movie: "Film", tv: "Serie TV" } as const;

/** Etichette dei tipi di offerta JustWatch; un codice sconosciuto resta grezzo. */
const PAYMENT_LABELS: Record<string, string> = {
  FLATRATE: "Abbonamento",
  FREE: "Gratis",
  ADS: "Con pubblicità",
  RENT: "Noleggio",
  BUY: "Acquisto",
  CINEMA: "Cinema",
};

/** Nessun candidato: riferimento stabile per i memo del catalogo. */
const EMPTY_CANDIDATES: readonly ProviderCandidate[] = [];

/** Come si chiama la fonte nel selettore e nel menu. */
const sourceLabel = (source: string) =>
  source === "tmdb" ? "TMDb" : source === "justwatch" ? "JustWatch" : "TVDB";

/** Categorie del menu: che tipo di catalogo copre il candidato, per fonte. */
const CATEGORY_ORDER = [
  { key: "movie-and-tv", label: "Film e serie" },
  { key: "movie-only", label: "Solo film" },
  { key: "tv-only", label: "Solo serie" },
  { key: "package", label: "Pacchetti della fonte" },
  { key: "company", label: "Company (metadati)" },
] as const;

type CategoryKey = (typeof CATEGORY_ORDER)[number]["key"];

/** TMDb espone gli ID per media; JustWatch e TVDB non distinguono film e serie. */
function candidateCategory(candidate: ProviderCandidate): CategoryKey {
  if (candidate.source_key === "justwatch") return "package";
  if (candidate.source_key === "tvdb") return "company";
  const hasMovie = Boolean(candidate.tmdb_movie_id);
  const hasTv = Boolean(candidate.tmdb_tv_id);
  if (hasMovie && hasTv) return "movie-and-tv";
  if (hasMovie) return "movie-only";
  if (hasTv) return "tv-only";
  return "movie-and-tv";
}

const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

interface SnapshotFreshness {
  lastValidAt: string | null;
  collections: number;
  stale: boolean;
}

function freshnessByProvider(collections: readonly Collection[]): Map<string, SnapshotFreshness> {
  const result = new Map<string, SnapshotFreshness>();
  for (const collection of collections) {
    if (!collection.provider_id) continue;
    const current = result.get(collection.provider_id) ?? {
      lastValidAt: null,
      collections: 0,
      stale: false,
    };
    current.collections += 1;
    const finishedAt = collection.last_valid_snapshot?.finished_at ?? null;
    if (finishedAt && (!current.lastValidAt || finishedAt > current.lastValidAt)) {
      current.lastValidAt = finishedAt;
    }
    result.set(collection.provider_id, current);
  }
  for (const value of result.values()) {
    value.stale =
      !value.lastValidAt || Date.now() - new Date(value.lastValidAt).getTime() > STALE_AFTER_MS;
  }
  return result;
}

function MappingCell({
  movieId,
  showId,
}: {
  movieId: string | null | undefined;
  showId: string | null | undefined;
}) {
  return (
    <div className="flex flex-col gap-1 text-xs">
      <span className="text-ink-muted">
        Film:{" "}
        <span className="font-mono text-ink">{movieId ?? "—"}</span>
      </span>
      <span className="text-ink-muted">
        Serie:{" "}
        <span className="font-mono text-ink">{showId ?? "—"}</span>
      </span>
    </div>
  );
}

function justwatchCoverageLabel(provider: Provider): string {
  if (provider.justwatch_movie_covered && provider.justwatch_tv_covered) return "Film e serie";
  if (provider.justwatch_movie_covered) return "Film";
  if (provider.justwatch_tv_covered) return "Serie TV";
  return "—";
}

function JustWatchMappingCell({ provider }: { provider: Provider }) {
  if (!hasJustWatchMapping(provider)) {
    return <span className="text-xs text-ink-faint">Non mappato</span>;
  }
  return (
    <div className="flex flex-col gap-1 text-xs">
      <span className="text-ink-muted">
        ID: <span className="font-mono text-ink">{provider.justwatch_provider_id}</span>
      </span>
      <span className="text-ink-muted">
        Contenuto: <span className="text-ink">{justwatchCoverageLabel(provider)}</span>
      </span>
      <span className="text-ink-muted">
        Offerte:{" "}
        <span className="text-ink">
          {provider.justwatch_monetization_types.length > 0
            ? provider.justwatch_monetization_types.join(", ")
            : "—"}
        </span>
      </span>
    </div>
  );
}

function ProviderCard({
  provider,
  freshness,
  collections,
  onDelete,
  onDeleteCollection,
  deleting,
  deletingCollectionId,
}: {
  provider: Provider;
  freshness: SnapshotFreshness | undefined;
  collections: readonly Collection[];
  onDelete: (provider: Provider) => void;
  onDeleteCollection: (collection: Collection) => void;
  deleting: boolean;
  deletingCollectionId: string | null;
}) {
  const { country } = useCountry();
  const linkedCollections = Math.max(
    provider.collections_count,
    collections.length,
    freshness?.collections ?? 0,
  );
  return (
    <article
      data-testid={`provider-card-${provider.slug}`}
      className="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-card"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-ink">{provider.name}</h3>
          <p className="text-xs text-ink-muted">
            {provider.kind} · {provider.country_code}
          </p>
        </div>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-ink-muted">
          <IconBuilding />
        </span>
      </div>

      <div className="space-y-2">
        {hasJustWatchMapping(provider) ||
        provider.tmdb_provider_id_movie != null ||
        provider.tmdb_provider_id_tv != null ? (
          <div>
            <p className="mb-1 text-xs font-medium text-ink-muted">Mapping</p>
            <div className="space-y-1 text-xs">
              {hasJustWatchMapping(provider) && provider.justwatch_movie_covered ? (
                <p className="text-ink-muted">
                  JustWatch · Film —{" "}
                  <span className="font-mono text-ink">{provider.justwatch_provider_id}</span>
                </p>
              ) : null}
              {hasJustWatchMapping(provider) && provider.justwatch_tv_covered ? (
                <p className="text-ink-muted">
                  JustWatch · Serie TV —{" "}
                  <span className="font-mono text-ink">{provider.justwatch_provider_id}</span>
                </p>
              ) : null}
              {provider.tmdb_provider_id_movie != null ? (
                <p className="text-ink-muted">
                  TMDb · Film —{" "}
                  <span className="font-mono text-ink">{provider.tmdb_provider_id_movie}</span>
                </p>
              ) : null}
              {provider.tmdb_provider_id_tv != null ? (
                <p className="text-ink-muted">
                  TMDb · Serie TV —{" "}
                  <span className="font-mono text-ink">{provider.tmdb_provider_id_tv}</span>
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        {provider.tvdb_company_id ? (
          <div>
            <p className="mb-1 text-xs font-medium text-ink-muted">Company TheTVDB</p>
            <StatusPill
              label={`${provider.tvdb_company_id} · metadati, non disponibilità IT`}
              tone="neutral"
            />
          </div>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <dt className="text-xs text-ink-faint">Collezioni film</dt>
          <dd className="font-semibold tabular-nums text-ink">
            {formatNumber(provider.movie_collections)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-faint">Collezioni serie</dt>
          <dd className="font-semibold tabular-nums text-ink">
            {formatNumber(provider.show_collections)}
          </dd>
        </div>
      </dl>

      <div className="mt-auto space-y-1 border-t border-line pt-3">
        <p className="text-xs text-ink-faint">Ultimo snapshot valido</p>
        {freshness?.lastValidAt ? (
          <Timestamp value={freshness.lastValidAt} className="text-xs" />
        ) : (
          <p className="text-xs text-ink-muted">Mai acquisito</p>
        )}
        <div className="mt-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink-muted">
              Collezioni locali ({formatNumber(collections.length)})
            </p>
            <Link
              to={withCountry(`/app/collections?provider=${provider.id}`, country)}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent underline"
            >
              <IconLayers />
              Apri elenco
            </Link>
          </div>
          {collections.length > 0 ? (
            <ul className="mt-1 max-h-44 space-y-1.5 overflow-y-auto pr-1">
              {collections.map((collection) => (
                <li
                  key={collection.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface-muted px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/app/collections/${collection.id}`}
                      className="block truncate text-xs font-medium text-ink underline"
                    >
                      {collection.name}
                    </Link>
                    <span className="text-[11px] text-ink-faint">
                      {collection.media_type === "MOVIE" ? "Film" : "Serie"}
                    </span>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    busy={deletingCollectionId === collection.id}
                    title={`Elimina ${collection.name} e i suoi dati locali; le liste MDBList remote non vengono toccate.`}
                    data-testid={`provider-collection-delete-${collection.slug}`}
                    onClick={() => onDeleteCollection(collection)}
                  >
                    <IconTrash />
                    Elimina
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-ink-muted">Nessuna collezione locale.</p>
          )}
        </div>
        <Button
          variant="danger"
          size="sm"
          className="mt-2 w-full"
          busy={deleting}
          title={
            linkedCollections > 0
              ? `Elimina ${provider.name} e le ${formatNumber(
                  linkedCollections,
                )} collezioni locali collegate.`
              : `Elimina ${provider.name}`
          }
          data-testid={`provider-delete-${provider.slug}`}
          onClick={() => onDelete(provider)}
        >
          <IconTrash />
          Elimina
        </Button>
      </div>
    </article>
  );
}

function providerColumns(
  freshness: Map<string, SnapshotFreshness>,
  onDelete: (provider: Provider) => void,
  deletingId: string | null,
): Column<Provider>[] {
  return [
    { key: "name", header: "Provider", render: (provider) => provider.name },
    { key: "kind", header: "Tipo", render: (provider) => provider.kind },
    { key: "country", header: "Paese", render: (provider) => provider.country_code },
    {
      key: "mapping",
      header: "Mapping TMDb",
      render: (provider) => (
        <MappingCell
          movieId={provider.tmdb_provider_id_movie}
          showId={provider.tmdb_provider_id_tv}
        />
      ),
    },
    {
      key: "justwatch",
      header: "Mapping JustWatch",
      render: (provider) => <JustWatchMappingCell provider={provider} />,
    },
    {
      key: "collections",
      header: "Copertura",
      render: (provider) =>
        `${formatNumber(provider.movie_collections)} film · ${formatNumber(
          provider.show_collections,
        )} serie`,
    },
    {
      key: "freshness",
      header: "Ultimo snapshot",
      render: (provider) => {
        const info = freshness.get(provider.id);
        if (!info?.lastValidAt) return <span className="text-xs text-ink-muted">Mai</span>;
        return <Timestamp value={info.lastValidAt} className="text-xs" />;
      },
    },
    {
      key: "actions",
      header: "Azioni",
      render: (provider) => {
        const linkedCollections = Math.max(
          provider.collections_count,
          freshness.get(provider.id)?.collections ?? 0,
        );
        return (
          <Button
            variant="danger"
            size="sm"
            busy={deletingId === provider.id}
            title={
              linkedCollections > 0
                ? `Elimina ${provider.name} e le ${formatNumber(
                    linkedCollections,
                  )} collezioni locali collegate.`
                : `Elimina ${provider.name}`
            }
            data-testid={`provider-delete-${provider.slug}`}
            onClick={() => onDelete(provider)}
          >
            <IconTrash />
            Elimina
          </Button>
        );
      },
    },
  ];
}

function CreateProviderCard({ country, onClose }: { country: string; onClose: () => void }) {
  const createProvider = useCreateProvider();
  const [payload, setPayload] = useState<
    Omit<ProviderCreatePayload, "justwatch_monetization_types">
  >({
    slug: "",
    name: "",
    tmdb_movie_id: "",
    tmdb_tv_id: "",
    justwatch_short_name: "",
    justwatch_technical_name: "",
    tvdb_company_id: "",
  });
  // Declared JustWatch types of the chosen catalog entry. They are only a
  // starting point: the backend derives the payment model from them and the
  // justwatch-collections sync replaces it with the measured profile.
  const [offers, setOffers] = useState<string[]>([]);
  const catalog = useProviderCatalog(country);
  const [candidateKey, setCandidateKey] = useState("");
  const [catalogQuery, setCatalogQuery] = useState("");
  // I due selettori sopra il provider: la fonte del catalogo e il contenuto
  // che interessa. Lo stato è solo la scelta esplicita dell'operatore; il
  // default (prima fonte arrivata, primo contenuto disponibile) è derivato.
  const [sourceKey, setSourceKey] = useState<string | null>(null);
  const [mediaKind, setMediaKind] = useState<CatalogMediaKind | null>(null);
  const [paymentCode, setPaymentCode] = useState<string | null>(null);

  const allCandidates = catalog.data?.items ?? EMPTY_CANDIDATES;
  const sourceOptions = useMemo(
    () => catalogSourceOptions(allCandidates),
    [allCandidates],
  );
  const activeSource =
    sourceOptions.find((option) => option.source === sourceKey) ?? sourceOptions[0];
  const sourceCandidates = useMemo(
    () => filterCatalogCandidates(allCandidates, activeSource?.source ?? "", null),
    [allCandidates, activeSource],
  );
  const mediaOptions = useMemo(() => catalogMediaOptions(sourceCandidates), [sourceCandidates]);
  const activeMedia =
    mediaOptions.find((option) => option.kind === mediaKind) ?? mediaOptions[0] ?? null;
  const paymentOptions = useMemo(
    () => catalogPaymentOptions(sourceCandidates),
    [sourceCandidates],
  );
  const activePayment =
    paymentOptions.find((option) => option.code === paymentCode) ?? null;
  const selectable = useMemo(
    () =>
      filterCatalogCandidates(
        allCandidates,
        activeSource?.source ?? "",
        activeMedia?.kind ?? null,
        activePayment?.code ?? null,
      ),
    [allCandidates, activeSource, activeMedia, activePayment],
  );

  const matching = useMemo(() => {
    const needle = catalogQuery.trim().toLocaleLowerCase("it");
    return selectable.filter((candidate) =>
      candidate.name.toLocaleLowerCase("it").includes(needle),
    );
  }, [selectable, catalogQuery]);

  const groupedCandidates = useMemo(() => {
    if (!activeSource) return [];
    return [
      {
        source: activeSource.source,
        label: sourceLabel(activeSource.source),
        categories: CATEGORY_ORDER.map((category) => ({
          key: category.key,
          label: category.label,
          items: matching.filter((candidate) => candidateCategory(candidate) === category.key),
        })).filter((category) => category.items.length > 0),
      },
    ];
  }, [activeSource, matching]);

  const chooseCandidate = (key: string) => {
    setCandidateKey(key);
    const candidate = (catalog.data?.items ?? []).find((item) => item.key === key);
    if (candidate) applyCandidate(candidate);
  };

  // Nome della voce applicata: il selettore lo mostra a menu chiuso, così la
  // scelta resta leggibile nel controllo che l'ha fatta.
  const selectedCandidate = useMemo(
    () => allCandidates.find((candidate) => candidate.key === candidateKey) ?? null,
    [allCandidates, candidateKey],
  );

  const applyCandidate = (candidate: ProviderCandidate) => {
    setPayload({
      slug: candidate.suggested_slug,
      name: candidate.name,
      tmdb_movie_id: candidate.tmdb_movie_id ?? "",
      tmdb_tv_id: candidate.tmdb_tv_id ?? "",
      justwatch_short_name: candidate.justwatch_short_name ?? "",
      justwatch_technical_name: candidate.justwatch_technical_name ?? "",
      tvdb_company_id: candidate.tvdb_company_id ?? "",
    });
    setOffers(candidate.justwatch_monetization_types);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await createProvider.mutateAsync({
      ...payload,
      slug: payload.slug.trim(),
      name: payload.name.trim(),
      tmdb_movie_id: payload.tmdb_movie_id?.trim() || undefined,
      tmdb_tv_id: payload.tmdb_tv_id?.trim() || undefined,
      justwatch_short_name: payload.justwatch_short_name?.trim() || undefined,
      justwatch_technical_name: payload.justwatch_technical_name?.trim() || undefined,
      // Il contenuto scelto (Film o Serie TV) registra cosa il provider mappa:
      // il package JustWatch di per sé non distingue i media.
      ...(payload.justwatch_short_name?.trim()
        ? {
            justwatch_covers_movie: activeMedia ? activeMedia.kind === "movie" : true,
            justwatch_covers_tv: activeMedia ? activeMedia.kind === "tv" : true,
          }
        : {}),
      justwatch_monetization_types: offers,
      tvdb_company_id: payload.tvdb_company_id?.trim() || undefined,
    });
    onClose();
  };

  const emptyCatalogHint =
    "Nessun provider a catalogo per questo paese: senza una scelta dal catalogo il provider non si può creare.";
  const poolCount = `${formatNumber(selectable.length)} ${selectable.length === 1 ? "voce" : "voci"}`;
  const providerHint = catalog.isLoading
    ? "Sto leggendo il catalogo…"
    : !activeSource
      ? emptyCatalogHint
      : activeMedia
        ? `${poolCount} di ${sourceLabel(activeSource.source)} ${
            activeMedia.kind === "movie" ? "per i film" : "per le serie TV"
          }: scrivi parte del nome o apri il menu. Scegliere una voce compila gli identificativi.`
        : `${poolCount} di ${sourceLabel(
            activeSource.source,
          )}: scrivi parte del nome o apri il menu. Scegliere una voce compila gli identificativi.`;

  return (
    <Card className="mb-6" testId="provider-create-card">
      <div className="mb-3">
        <h2 className="text-lg font-semibold text-ink">Nuovo provider</h2>
        <p className="text-sm text-ink-muted">
          Un provider è un servizio che vuoi monitorare: Netflix, RaiPlay, un servizio locale.
          Scegli fonte, contenuto e provider dal catalogo: gli identificativi si compilano da
          soli. Servono almeno un identificativo TMDb o JustWatch perché il provider possa avere
          collezioni.
        </p>
      </div>
      <div className="mb-4 space-y-4 rounded-lg border border-line bg-surface-muted p-3">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-ink">Fonte</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Fonte del catalogo">
            {sourceOptions.map((option) => (
              <ToggleChip
                key={option.source}
                pressed={activeSource?.source === option.source}
                onClick={() => setSourceKey(option.source)}
                title={`${formatNumber(option.count)} voci a catalogo`}
              >
                {sourceLabel(option.source)}
              </ToggleChip>
            ))}
          </div>
          <p className="text-xs text-ink-muted">
            {catalog.isLoading
              ? "Sto leggendo il catalogo…"
              : sourceOptions.length === 0
                ? emptyCatalogHint
                : "La fonte decide quali identificativi offre la scelta: TMDb porta gli ID per film e serie, JustWatch i package con le offerte."}
          </p>
        </div>

        {mediaOptions.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-ink">Contenuto</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Contenuto del catalogo">
              {mediaOptions.map((option) => (
                <ToggleChip
                  key={option.kind}
                  pressed={activeMedia?.kind === option.kind}
                  onClick={() => setMediaKind(option.kind)}
                  title={`${formatNumber(option.count)} voci a catalogo`}
                >
                  {MEDIA_LABELS[option.kind]}
                </ToggleChip>
              ))}
            </div>
            <p className="text-xs text-ink-muted">
              {sourceCandidates.some(
                (candidate) => candidate.tmdb_movie_id != null || candidate.tmdb_tv_id != null,
              )
                ? "I provider con entrambi gli identificativi compaiono in entrambe le scelte."
                : "Il filtro arriva dai titoli popolari del paese: i package non ancora misurati compaiono in entrambe le scelte."}
            </p>
          </div>
        ) : null}

        {paymentOptions.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-ink">Tipo di abbonamento</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo di abbonamento">
              {paymentOptions.map((option) => (
                <ToggleChip
                  key={option.code}
                  pressed={activePayment?.code === option.code}
                  onClick={() =>
                    setPaymentCode(activePayment?.code === option.code ? null : option.code)
                  }
                  title={`${formatNumber(option.count)} voci a catalogo`}
                >
                  {PAYMENT_LABELS[option.code] ?? option.code}
                </ToggleChip>
              ))}
            </div>
            <p className="text-xs text-ink-muted">
              Dalle offerte osservate nei titoli popolari del paese: chi non è stato
              misurato resta visibile; tocca di nuovo il tipo per togliere il filtro.
            </p>
          </div>
        ) : null}

        <Field id="provider-catalog-search" label="Provider" hint={providerHint}>
          <ProviderCatalogPicker
            id="provider-catalog-search"
            value={catalogQuery}
            onChange={setCatalogQuery}
            groups={groupedCandidates}
            selectedLabel={selectedCandidate?.name}
            onSelect={(candidate) => chooseCandidate(candidate.key)}
          />
        </Field>
        {catalog.data ? (
          <p className="mt-2 text-xs text-ink-muted">
            {catalog.data.sources
              .map(
                (source) =>
                  `${sourceLabel(source.source_key)}: ${
                    source.status === "OK"
                      ? "catalogo disponibile"
                      : source.status === "MISSING_CREDENTIAL"
                        ? "serve una credenziale"
                        : source.status === "MANUAL_ONLY"
                          ? "solo inserimento manuale"
                          : source.status === "UNSUPPORTED_COUNTRY"
                            ? "paese non coperto da questa fonte"
                            : "non disponibile"
                  }`,
              )
              .join(" · ")}
          </p>
        ) : null}
        {catalog.data?.sources.some(
          (source) => source.source_key === "tvdb" && source.status === "MISSING_CREDENTIAL",
        ) ? (
          <p className="mt-2 text-xs text-ink-muted">
            TheTVDB è opzionale: per cercare le sue company aggiungi la API key in{" "}
            <Link className="text-accent underline" to="/app/settings">
              Impostazioni → Credenziali
            </Link>
            . TVDB fornisce company ID e metadati, non la disponibilità per paese.
          </p>
        ) : null}
        {catalog.data?.sources.some(
          (source) => source.source_key === "tvdb" && source.status === "MANUAL_ONLY",
        ) ? (
          <p className="mt-2 text-xs text-ink-muted">
            TheTVDB non espone un elenco di provider streaming: inserisci il Company ID
            nel campo dedicato, oppure cerca il nome sul sito TheTVDB.
          </p>
        ) : null}
        {catalog.isError ? <ErrorState error={catalog.error} /> : null}
      </div>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
        <h3 className="text-sm font-semibold text-ink sm:col-span-2">
          Nome e identificativi del provider
        </h3>
        <p className="text-xs text-ink-muted sm:col-span-2">
          Il nome è ciò che leggi nelle schermate; l’identificativo è ciò che compare negli
          indirizzi e rende il provider unico.
        </p>
        <Field
          id="provider-name"
          label="Nome del provider"
          hint="Come lo vedi in dashboard, collezioni e matrice. Es. Netflix, RaiPlay."
        >
          <Input
            id="provider-name"
            value={payload.name}
            onChange={(event) => setPayload({ ...payload, name: event.target.value })}
            placeholder="Mio Provider"
            required
          />
        </Field>
        <Field
          id="provider-slug"
          label="Identificativo (slug)"
          hint="Versione corta e unica usata negli indirizzi: minuscole, numeri e trattini. Es. netflix."
        >
          <Input
            id="provider-slug"
            value={payload.slug}
            onChange={(event) => setPayload({ ...payload, slug: event.target.value })}
            placeholder="mio-provider"
            required
          />
        </Field>
        <h3 className="text-sm font-semibold text-ink sm:col-span-2">
          Identificativo TheTVDB (solo metadati)
        </h3>
        <p className="text-xs text-ink-muted sm:col-span-2">
          TheTVDB non dice dove il servizio è disponibile: aggiunge solo un ID azienda per
          collegare metadati di film e serie.
        </p>
        <Field
          id="provider-tvdb-company"
          label="ID azienda su TheTVDB"
          hint="Cerca l’azienda per nome: il numero viene compilato da solo. Aggiunge metadati, non disponibilità nel paese."
        >
          <TvdbCompanySelect
            id="provider-tvdb-company"
            value={payload.tvdb_company_id ?? ""}
            onChange={(companyId) => setPayload({ ...payload, tvdb_company_id: companyId })}
          />
        </Field>
        <div className="flex items-end gap-2 sm:col-span-2">
          <Button type="submit" busy={createProvider.isPending} disabled={!candidateKey}>
            Crea provider
          </Button>
          <p className="text-xs text-ink-muted">
            {candidateKey
              ? "Gli identificativi arrivano dal catalogo e restano “da verificare” finché non li controlli sulla fonte."
              : "Scegli prima un provider dal catalogo: gli identificativi non si possono aggiungere dopo."}
          </p>
        </div>
      </form>
      {createProvider.isError ? (
        <div className="mt-3">
          <ErrorState error={createProvider.error} />
        </div>
      ) : null}
    </Card>
  );
}

export default function ProvidersPage() {
  const { country, setCountry } = useCountry();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [showCreate, setShowCreate] = useState(false);
  const providers = useProviders(country);
  const collections = useCollections({});
  const bindings = useBindings();
  const deleteProvider = useDeleteProvider();
  const deleteCollection = useDeleteCollection();
  const freshness = useMemo(
    () => freshnessByProvider(collections.data ?? []),
    [collections.data],
  );
  const collectionsByProvider = useMemo(() => {
    const grouped = new Map<string, Collection[]>();
    for (const collection of collections.data ?? []) {
      if (!collection.provider_id) continue;
      const list = grouped.get(collection.provider_id) ?? [];
      list.push(collection);
      grouped.set(collection.provider_id, list);
    }
    return grouped;
  }, [collections.data]);

  const handleDelete = (provider: Provider) => {
    const loadedCollections = (collections.data ?? []).filter(
      (collection) => collection.provider_id === provider.id,
    ).length;
    const linkedCount = Math.max(provider.collections_count, loadedCollections);
    const linked =
      linkedCount > 0
        ? ` Verranno rimosse anche ${formatNumber(
            linkedCount,
          )} collezioni locali collegate con la loro cronologia. Le liste MDBList remote non vengono toccate.`
        : " Nessuna collezione locale è collegata.";
    const confirmed = window.confirm(
      `Eliminare il provider “${provider.name}”?${linked}`,
    );
    if (!confirmed) return;
    deleteProvider.mutate(provider.id);
  };

  const handleDeleteCollection = (collection: Collection) => {
    const confirmed = window.confirm(
      `Eliminare la collezione “${collection.name}”? Verranno rimossi gli snapshot locali, l'eventuale binding e la cronologia delle run. Le liste MDBList remote non vengono toccate.`,
    );
    if (!confirmed) return;
    deleteCollection.mutate(collection.id);
  };

  const allProviders = providers.data ?? [];
  const knownChips = KNOWN_PROVIDERS.filter((name) =>
    allProviders.some((provider) =>
      provider.name.toLowerCase().includes(name.toLowerCase()),
    ),
  );
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? allProviders.filter(
        (provider) =>
          provider.name.toLowerCase().includes(needle) ||
          provider.slug.toLowerCase().includes(needle) ||
          provider.kind.toLowerCase().includes(needle),
      )
    : allProviders;

  return (
    <>
      <PageHeader
        eyebrow="Fonti"
        title="Provider"
        description="Provider canonici con mapping TMDb, copertura film/serie e freschezza degli snapshot."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setShowCreate((current) => !current)}
              data-testid="provider-create-toggle"
            >
              {showCreate ? "Chiudi" : "Aggiungi provider"}
            </Button>
            <div className="flex gap-1 rounded-md border border-line bg-surface p-1">
            <ToggleChip
              pressed={view === "cards"}
              onClick={() => setView("cards")}
              className="border-0"
            >
              <IconGrid />
              Card
            </ToggleChip>
            <ToggleChip
              pressed={view === "table"}
              onClick={() => setView("table")}
              className="border-0"
            >
              <IconLayers />
              Tabella
            </ToggleChip>
            </div>
          </div>
        }
      />

      {showCreate ? <CreateProviderCard country={country} onClose={() => setShowCreate(false)} /> : null}

      <Card className="mb-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <Field
            id="country"
            label="Paese"
            hint="Cerca per nome o codice ISO 3166-1 (es. Italia o IT)."
          >
            <CountrySelect id="country" value={country} onChange={setCountry} />
          </Field>
          <Field
            id="provider-search"
            label="Cerca provider"
            hint={
              allProviders.length > 0
                ? "Scrivi per filtrare o scegli dall'elenco dei provider presenti."
                : undefined
            }
          >
            <ProviderSuggest
              id="provider-search"
              value={query}
              onChange={setQuery}
              providers={allProviders}
            />
          </Field>
        </div>

        {knownChips.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <ToggleChip pressed={query === ""} onClick={() => setQuery("")}>
              Tutti
            </ToggleChip>
            {knownChips.map((name) => (
              <ToggleChip
                key={name}
                pressed={query === name}
                onClick={() => setQuery(query === name ? "" : name)}
              >
                {name}
              </ToggleChip>
            ))}
          </div>
        ) : null}
      </Card>

      {providers.isPending ? <TableSkeleton /> : null}

      {providers.isSuccess ? (
        <div className="mb-6">
          <ProviderMatrix
            country={country}
            providers={providers.data}
            collections={collections.data ?? []}
            bindings={bindings.data ?? []}
          />
        </div>
      ) : null}

      {providers.isError ? (
        <ErrorState error={providers.error} onRetry={() => void providers.refetch()} />
      ) : null}
      {deleteProvider.isError ? (
        <div className="mb-4">
          <ErrorState error={deleteProvider.error} />
        </div>
      ) : null}
      {deleteCollection.isError ? (
        <div className="mb-4">
          <ErrorState error={deleteCollection.error} />
        </div>
      ) : null}

      {providers.isSuccess ? (
        <>
          <StaleBanner updatedAt={providers.dataUpdatedAt} />
          {filtered.length === 0 ? (
            <EmptyState
              title="Nessun provider disponibile"
              description={
                needle
                  ? `Nessun provider corrisponde a “${query}” per il paese ${country}.`
                  : `Nessun provider canonico per il paese ${country}.`
              }
              action={
                needle ? (
                  <Button variant="secondary" onClick={() => setQuery("")}>
                    Azzera la ricerca
                  </Button>
                ) : undefined
              }
            />
          ) : view === "cards" ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((provider) => (
                <ProviderCard
                  key={provider.id}
                  provider={provider}
                  freshness={freshness.get(provider.id)}
                  collections={collectionsByProvider.get(provider.id) ?? []}
                  onDelete={handleDelete}
                  onDeleteCollection={handleDeleteCollection}
                  deleting={deleteProvider.isPending && deleteProvider.variables === provider.id}
                  deletingCollectionId={
                    deleteCollection.isPending
                      ? (deleteCollection.variables ?? null)
                      : null
                  }
                />
              ))}
            </div>
          ) : (
            <Card>
              <DataTable
                caption={`Provider per il paese ${country}`}
                columns={providerColumns(
                  freshness,
                  handleDelete,
                  deleteProvider.isPending ? (deleteProvider.variables ?? null) : null,
                )}
                rows={filtered}
                rowKey={(provider) => provider.id}
              />
            </Card>
          )}
        </>
      ) : null}
    </>
  );
}
