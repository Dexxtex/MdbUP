import { Link } from "react-router-dom";
import { useCollections, useSettings } from "../hooks/queries";
import { useUpdateSettings } from "../hooks/mutations";
import type { Collection } from "../api/types";
import {
  ErrorState,
  EmptyState,
  InlineNotice,
  StaleBanner,
  TableSkeleton,
} from "../components/ui/feedback";
import {
  Card,
  PageHeader,
  SectionLabel,
  Switch,
  ToggleChip,
} from "../components/ui/primitives";
import { CollectionSourceBadge } from "../components/ui/badges";
import { StatCard } from "../components/ui/stat-card";
import { StatusPill } from "../components/ui/status-pill";
import { useToast } from "../components/ui/toast";
import { collectionKindLabel, collectionProviderName } from "../lib/collections";
import { formatNumber } from "../lib/format";
import { IconFilter, IconLayers, IconRefresh } from "../components/ui/icons";

function filterSummary(collection: Collection): string[] {
  const filters = (collection.filters ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  const genres = String(filters.with_genres ?? "").trim();
  if (genres) {
    const count = genres.split(",").length;
    parts.push(count === 1 ? "1 genere TMDb" : `${count} generi TMDb`);
  }
  if (Array.isArray(filters.genres) && filters.genres.length > 0) {
    parts.push(
      filters.genres.length === 1
        ? "1 categoria JustWatch"
        : `${filters.genres.length} categorie JustWatch`,
    );
  }
  const exclude = String(filters.exclude_genres ?? "").trim();
  if (exclude) {
    const count = exclude.split(",").length;
    parts.push(count === 1 ? "1 genere escluso" : `${count} generi esclusi`);
  }
  if (filters.min_vote_average != null) parts.push(`voto ≥ ${String(filters.min_vote_average)}`);
  if (filters.min_vote_count != null) parts.push(`voti ≥ ${String(filters.min_vote_count)}`);
  if (filters.year_from != null || filters.year_to != null) {
    parts.push(`anni ${filters.year_from ?? "—"}–${filters.year_to ?? "—"}`);
  }
  if (filters.original_language) parts.push(`lingua ${String(filters.original_language)}`);
  if (Array.isArray(filters.source_collection_ids) && filters.source_collection_ids.length > 0) {
    parts.push(
      filters.source_collection_ids.length === 1
        ? "1 sorgente"
        : `${filters.source_collection_ids.length} sorgenti`,
    );
  }
  if (filters.combine_mode) {
    parts.push(filters.combine_mode === "INTERSECTION" ? "intersezione" : "unione");
  }
  if (filters.window_days != null) parts.push(`finestra ${String(filters.window_days)}g`);
  return parts;
}

export default function RulesPage() {
  const toast = useToast();
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const collections = useCollections({});

  const data = settings.data ?? {};
  const dynamicCollections = (collections.data ?? []).filter(
    (collection) => collection.kind !== "STATIC",
  );
  const defaultSource = data.default_source === "tmdb" ? "tmdb" : "justwatch";

  const save = (patch: Record<string, unknown>, message: string) => {
    updateSettings.mutate(patch, {
      onSuccess: () => toast.notify({ tone: "success", title: message }),
    });
  };

  return (
    <>
      <PageHeader
        eyebrow="Politiche"
        title="Regole & Filtri"
        description="Le regole globali applicate a tutte le collezioni dinamiche e ai binding MDBList: soglie, fonte predefinita, fallback e deduplicazione."
        actions={
          <Link
            to="/app/settings?tab=maintenance"
            className="inline-flex min-h-10 items-center rounded-lg border border-line bg-surface-elevated px-4 text-sm font-semibold text-ink hover:bg-surface-muted"
          >
            Apri Impostazioni
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label="Soglia rimozioni assoluta"
          value={formatNumber(Number(data.sync_max_removal_absolute ?? 50))}
          hint="Oltre questa soglia il piano richiede approvazione"
          icon={<IconRefresh />}
          tone="warning"
          testId="rules-threshold-absolute"
        />
        <StatCard
          label="Soglia rimozioni %"
          value={`${String(data.sync_max_removal_percent ?? 10)}%`}
          hint="Percentuale calcolata sugli elementi remoti"
          icon={<IconFilter />}
          tone="danger"
          testId="rules-threshold-percent"
        />
        <StatCard
          label="Fonte predefinita"
          value={defaultSource === "tmdb" ? "TMDb" : "JustWatch"}
          hint="Proposta dal builder per le nuove collezioni"
          icon={<IconLayers />}
          tone="accent"
          testId="rules-default-source"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionLabel as="h2" className="mb-3">
            Regole globali di sincronizzazione
          </SectionLabel>
          {settings.isPending ? <TableSkeleton rows={3} /> : null}
          {settings.isError ? (
            <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
          ) : null}
          {settings.isSuccess ? (
            <div className="space-y-4">
              <StaleBanner updatedAt={settings.dataUpdatedAt} />
              <div className="inner-panel p-4">
                <p className="text-sm font-medium text-ink">Fonte predefinita del builder</p>
                <p className="mb-3 text-xs text-ink-muted">
                  Determina la fonte proposta quando crei una collezione.
                </p>
                <div className="flex flex-wrap gap-2">
                  <ToggleChip
                    testId="rules-default-justwatch"
                    pressed={defaultSource === "justwatch"}
                    onClick={() => save({ default_source: "justwatch" }, "Fonte predefinita: JustWatch")}
                  >
                    JustWatch
                  </ToggleChip>
                  <ToggleChip
                    testId="rules-default-tmdb"
                    pressed={defaultSource === "tmdb"}
                    onClick={() => save({ default_source: "tmdb" }, "Fonte predefinita: TMDb")}
                  >
                    TMDb
                  </ToggleChip>
                </div>
              </div>

              <div className="inner-panel flex items-start justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-medium text-ink">Pianificazione acquisizioni catalogo</p>
                  <p className="text-xs text-ink-muted">
                    Distribuisce le acquisizioni dei cataloghi nelle 24 ore.
                  </p>
                </div>
                <Switch
                  checked={data.catalog_schedule_enabled === true}
                  label="Pianificazione acquisizioni catalogo"
                  testId="rules-catalog-schedule"
                  onChange={(next) =>
                    save(
                      { catalog_schedule_enabled: next },
                      next ? "Pianificazione catalogo attivata" : "Pianificazione catalogo disattivata",
                    )
                  }
                />
              </div>

              <div className="inner-panel flex items-start justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-medium text-ink">Riepilogo giornaliero notifiche</p>
                  <p className="text-xs text-ink-muted">
                    Inviato alle {String(data.notifications_summary_hour ?? 8)}:00 ai canali
                    configurati.
                  </p>
                </div>
                <Switch
                  checked={data.notifications_summary_enabled === true}
                  label="Riepilogo giornaliero notifiche"
                  testId="rules-notifications-summary"
                  onChange={(next) =>
                    save(
                      { notifications_summary_enabled: next },
                      next ? "Riepilogo notifiche attivato" : "Riepilogo notifiche disattivato",
                    )
                  }
                />
              </div>

              <div className="inner-panel p-4">
                <p className="text-sm font-medium text-ink">Soglie di sicurezza</p>
                <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-ink-faint">Rimozioni max</dt>
                    <dd className="font-semibold tabular-nums text-ink">
                      {String(data.sync_max_removal_absolute ?? 50)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-faint">Rimozioni max %</dt>
                    <dd className="font-semibold tabular-nums text-ink">
                      {String(data.sync_max_removal_percent ?? 10)}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-faint">Aggiunte max %</dt>
                    <dd className="font-semibold tabular-nums text-ink">
                      {String(data.sync_max_addition_percent ?? 50)}%
                    </dd>
                  </div>
                </dl>
                <p className="mt-2 text-xs text-ink-muted">
                  Le soglie si modificano in{" "}
                  <Link className="font-medium text-accent underline" to="/app/settings?tab=maintenance">
                    Impostazioni → Parametri operativi
                  </Link>
                  .
                </p>
              </div>

              {updateSettings.isError ? <ErrorState error={updateSettings.error} /> : null}
            </div>
          ) : null}
        </Card>

        <Card>
          <SectionLabel as="h2" className="mb-3">
            Fallback &amp; deduplicazione
          </SectionLabel>
          <dl className="space-y-3 text-sm">
            <div className="inner-panel p-3">
              <dt className="font-medium text-ink">Identità del titolo</dt>
              <dd className="mt-1 text-xs text-ink-muted">
                Il diff usa prima l&apos;ID TMDb, poi l&apos;IMDb. Le righe senza un
                identificativo utilizzabile restano “non risolte”: sono visibili nel piano ma
                non vengono inviate a MDBList.
              </dd>
            </div>
            <div className="inner-panel p-3">
              <dt className="font-medium text-ink">Deduplicazione</dt>
              <dd className="mt-1 text-xs text-ink-muted">
                Film e serie restano separati. La stessa identità (tipo media + ID) compare una
                sola volta; i duplicati presenti sulla lista remota vengono rilevati e mostrati
                nel diff invece di essere rimossi a sorpresa.
              </dd>
            </div>
            <div className="inner-panel p-3">
              <dt className="font-medium text-ink">Combinata locale</dt>
              <dd className="mt-1 text-xs text-ink-muted">
                Con più sorgenti la modalità{" "}
                <span className="font-mono text-xs">UNION</span> unisce gli snapshot,
                <span className="font-mono text-xs"> INTERSECTION</span> tiene solo i titoli
                presenti in tutte. Nessuna chiamata alle fonti durante il calcolo.
              </dd>
            </div>
            <div className="inner-panel p-3">
              <dt className="font-medium text-ink">Sicurezza del sync</dt>
              <dd className="mt-1 text-xs text-ink-muted">
                <span className="font-mono text-xs">MIRROR</span> può rimuovere,{" "}
                <span className="font-mono text-xs">APPEND_ONLY</span> non rimuove mai. Le
                rimozioni oltre soglia bloccano il piano e richiedono approvazione esplicita;
                il primo run reale richiede un dry-run riuscito.
              </dd>
            </div>
            <div className="inner-panel p-3">
              <dt className="font-medium text-ink">JustWatch (aggregatore)</dt>
              <dd className="mt-1 text-xs text-ink-muted">
                Nessuna data di aggiunta dichiarata dalla fonte e nessuna sync MDBList
                automatica: restano snapshot e preview finché un dry-run non è completato.
              </dd>
            </div>
          </dl>
          <InlineNotice tone="info">
            Queste regole sono applicate dal backend: la UI mostra lo stato, non ricalcola i
            piani in locale.
          </InlineNotice>
        </Card>
      </div>

      <Card className="mt-6">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div>
            <SectionLabel as="h2">Filtri delle collezioni dinamiche</SectionLabel>
            <p className="mt-1 text-sm text-ink-muted">
              Cosa filtra ogni regola, con il collegamento diretto al builder.
            </p>
          </div>
          <Link
            to="/app/collections/new"
            className="inline-flex min-h-9 items-center rounded-lg cta-blue px-3 text-xs font-semibold"
          >
            Nuova collezione
          </Link>
        </div>

        {collections.isPending ? <TableSkeleton rows={4} /> : null}
        {collections.isError ? (
          <ErrorState error={collections.error} onRetry={() => void collections.refetch()} />
        ) : null}
        {collections.isSuccess && dynamicCollections.length === 0 ? (
          <EmptyState
            title="Nessuna collezione dinamica"
            description="Crea una collezione per vedere qui i suoi filtri."
          />
        ) : null}
        {collections.isSuccess && dynamicCollections.length > 0 ? (
          <ul className="divide-y divide-line/70">
            {dynamicCollections.map((collection) => {
              const summary = filterSummary(collection);
              return (
                <li
                  key={collection.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/app/collections/${collection.id}/edit`}
                        className="truncate text-sm font-semibold text-ink hover:text-accent"
                      >
                        {collection.name}
                      </Link>
                      <CollectionSourceBadge
                        label={collection.source_label ?? collection.source_key ?? "Fonte"}
                        tone={collection.source_key === "justwatch" ? "warning" : "info"}
                      />
                      <StatusPill
                        label={collection.media_type === "MOVIE" ? "Film" : "Serie"}
                        tone="neutral"
                      />
                      <span className="text-xs text-ink-muted">
                        {collectionKindLabel(collection.kind)} ·{" "}
                        {collectionProviderName(collection)}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      {summary.length > 0 ? summary.join(" · ") : "Nessun filtro: catalogo completo."}
                    </p>
                  </div>
                  <Link
                    to={`/app/collections/${collection.id}/edit`}
                    className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-line bg-surface-elevated px-3 text-xs font-semibold text-ink hover:bg-surface-muted"
                  >
                    Modifica regole
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : null}
      </Card>
    </>
  );
}
