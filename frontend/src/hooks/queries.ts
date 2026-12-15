import { useQueries, useQuery } from "@tanstack/react-query";
import { apiFetch, isApiError, pageItems } from "../api/client";
import {
  queryKeys,
  type BindingFilters,
  type CollectionFilters,
  type RunFilters,
} from "../api/query-keys";
import { settingsFromItems } from "../api/settings";
import { catalogChangesQuery, type CatalogChangeFilters } from "../lib/catalog-changes";
import type {
  AppSettings,
  Binding,
  CatalogChangeResponse,
  BindingList,
  Collection,
  CollectionList,
  Credential,
  CredentialList,
  DashboardResponse,
  EpisodeEventList,
  JustWatchGenre,
  NotificationChannel,
  NotificationChannelList,
  Operation,
  OperationList,
  Preview,
  Provider,
  ProviderCatalog,
  ProviderList,
  Run,
  RunStatus,
  SessionResponse,
  SettingsOut,
  Snapshot,
  SnapshotItemList,
  SourceSearchResponse,
  StaticItemsResponse,
  SnapshotList,
  Source,
  SourceList,
  SystemStatus,
  Target,
  TargetList,
  TVDbCompanyList,
} from "../api/types";

const ACTIVE_RUN_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>([
  "PENDING",
  "PREFLIGHT",
  "PLANNING",
  "AWAITING_APPROVAL",
  "APPLYING",
  "VERIFYING",
]);

export function isActiveRun(status: RunStatus | undefined): boolean {
  return status != null && ACTIVE_RUN_STATUSES.has(status);
}

// AWAITING_APPROVAL non cambia senza un'azione utente: non ha senso pollarla ogni 2 s.
const POLLING_RUN_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>([
  "PENDING",
  "PREFLIGHT",
  "PLANNING",
  "APPLYING",
  "VERIFYING",
]);

export function isPollingRun(status: RunStatus | undefined): boolean {
  return status != null && POLLING_RUN_STATUSES.has(status);
}

export function useSession() {
  return useQuery({
    queryKey: queryKeys.session,
    queryFn: ({ signal }) =>
      apiFetch<SessionResponse>("/auth/session", { signal }),
    retry: false,
    staleTime: 60_000,
  });
}

export function useDashboard(options: { poll?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => apiFetch<DashboardResponse>("/dashboard", { signal }),
    // La shell monta questo hook su ogni route: il polling resta opt-in sulla Dashboard.
    refetchInterval: options.poll ? 30_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useCatalogChanges(filters: CatalogChangeFilters) {
  return useQuery({
    queryKey: queryKeys.catalogChanges(filters),
    queryFn: ({ signal }) =>
      apiFetch<CatalogChangeResponse>(
        `/catalog-changes${catalogChangesQuery(filters)}`,
        { signal },
      ),
    staleTime: 15_000,
    retry: false,
  });
}

export function useProviders(country: string) {
  return useQuery({
    queryKey: queryKeys.providers(country),
    queryFn: async ({ signal }) => {
      const payload = await apiFetch<ProviderList>(
        `/providers?country=${encodeURIComponent(country)}`,
        { signal },
      );
      return pageItems<Provider>(payload);
    },
  });
}

/**
 * Ricerca company su TheTVDB (almeno 2 caratteri, come l'API): serve al campo
 * "ID azienda" del form provider. Nessuna disponibilità per paese.
 */
export function useTvdbCompanies(query: string) {
  const needle = query.trim();
  return useQuery({
    queryKey: queryKeys.tvdbCompanies(needle),
    queryFn: ({ signal }) =>
      apiFetch<TVDbCompanyList>(
        `/sources/tvdb/companies?q=${encodeURIComponent(needle)}`,
        { signal },
      ),
    enabled: needle.length >= 2,
    staleTime: 60_000,
    retry: false,
  });
}

export function useProviderCatalog(country: string) {
  return useQuery({
    queryKey: queryKeys.providerCatalog(country),
    queryFn: ({ signal }) =>
      apiFetch<ProviderCatalog>(
        `/providers/catalog?country=${encodeURIComponent(country)}`,
        { signal },
      ),
    staleTime: 5 * 60_000,
  });
}

export function useSources() {
  return useQuery({
    queryKey: queryKeys.sources,
    queryFn: async ({ signal }) => {
      const payload = await apiFetch<SourceList>("/sources", { signal });
      return pageItems<Source>(payload);
    },
  });
}

function collectionQueryString(filters: CollectionFilters): string {
  const params = new URLSearchParams();
  if (filters.providerId) params.set("provider_id", filters.providerId);
  if (filters.mediaType) params.set("media_type", filters.mediaType);
  if (filters.origin) params.set("origin", filters.origin);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.isActive) params.set("is_active", filters.isActive);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function useCollections(filters: CollectionFilters) {
  return useQuery({
    queryKey: queryKeys.collections(filters),
    queryFn: async ({ signal }) => {
      const payload = await apiFetch<CollectionList>(
        `/collections${collectionQueryString(filters)}`,
        { signal },
      );
      return pageItems<Collection>(payload);
    },
  });
}

export function useGenres(mediaType: string) {
  return useQuery({
    queryKey: queryKeys.genres(mediaType),
    queryFn: ({ signal }) =>
      apiFetch<{ media_type: string; items: { id: number; name: string }[] }>(
        `/genres?media_type=${encodeURIComponent(mediaType)}`,
        { signal },
      ),
    staleTime: Infinity,
  });
}

/**
 * Categorie JustWatch lette dall'endpoint della fonte (non da una copia
 * locale): `short_name` è il valore che il filtro accetta. Se la fonte non
 * risponde la UI lo dice e si può salvare senza categorie.
 */
export function useJustWatchGenres(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.justwatchGenres,
    queryFn: ({ signal }) =>
      apiFetch<{ items: JustWatchGenre[]; total: number }>(
        "/sources/justwatch/genres",
        { signal },
      ),
    enabled,
    staleTime: 10 * 60 * 1000,
  });
}

export function useCollection(collectionId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.collection(collectionId ?? ""),
    queryFn: ({ signal }) =>
      apiFetch<Collection>(`/collections/${collectionId}`, { signal }),
    enabled: Boolean(collectionId),
  });
}

export function useCollectionSnapshots(collectionId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.collectionSnapshots(collectionId ?? ""),
    queryFn: async ({ signal }) => {
      const payload = await apiFetch<SnapshotList>(
        `/collections/${collectionId}/snapshots`,
        { signal },
      );
      return pageItems<Snapshot>(payload);
    },
    enabled: Boolean(collectionId),
  });
}

export function useCollectionEpisodeEvents(
  collectionId: string | undefined,
  limit = 50,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.collectionEpisodeEvents(collectionId ?? "", limit),
    queryFn: ({ signal }) =>
      apiFetch<EpisodeEventList>(
        `/collections/${collectionId}/episode-events?limit=${limit}`,
        { signal },
      ),
    enabled: Boolean(collectionId) && enabled,
  });
}

export function useSnapshotItems(
  snapshotId: string | undefined,
  pageSize = 50,
  search = "",
) {
  const needle = search.trim();
  return useQuery({
    queryKey: queryKeys.snapshotItems(snapshotId ?? "", needle, pageSize),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        page: "1",
        page_size: String(pageSize),
      });
      if (needle) params.set("search", needle);
      return apiFetch<SnapshotItemList>(
        `/snapshots/${snapshotId}/items?${params.toString()}`,
        { signal },
      );
    },
    enabled: Boolean(snapshotId),
  });
}

export function useTargets(mediaType?: string) {
  return useQuery({
    queryKey: queryKeys.targets(mediaType),
    queryFn: async ({ signal }) => {
      const query = mediaType ? `?media_type=${encodeURIComponent(mediaType)}` : "";
      const payload = await apiFetch<TargetList>(`/targets${query}`, { signal });
      return pageItems<Target>(payload);
    },
  });
}

export function useBindings(
  filters: BindingFilters = {},
  options: { enabled?: boolean } = {},
) {
  const collectionId = filters.collectionId ?? "";
  const targetId = filters.targetId ?? "";
  const enabled = filters.enabled;
  const filterKey: BindingFilters = {
    ...(collectionId ? { collectionId } : {}),
    ...(targetId ? { targetId } : {}),
    ...(enabled !== undefined ? { enabled } : {}),
  };
  const hasFilters = Object.keys(filterKey).length > 0;
  return useQuery({
    queryKey: hasFilters ? queryKeys.bindingsList(filterKey) : queryKeys.bindings,
    enabled: options.enabled ?? true,
    queryFn: async ({ signal }) => {
      const all: Binding[] = [];
      let page = 1;
      for (;;) {
        const params = new URLSearchParams({
          page: String(page),
          page_size: "100",
        });
        if (collectionId) params.set("collection_id", collectionId);
        if (targetId) params.set("target_id", targetId);
        if (enabled !== undefined) params.set("enabled", String(enabled));
        const payload = await apiFetch<BindingList>(`/bindings?${params.toString()}`, { signal });
        const items = pageItems<Binding>(payload);
        all.push(...items);
        if (!payload.has_more || items.length === 0 || all.length >= payload.total) break;
        page += 1;
        if (page > 100) break;
      }
      return all;
    },
  });
}

export function useBinding(bindingId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.binding(bindingId ?? ""),
    queryFn: ({ signal }) =>
      apiFetch<Binding>(`/bindings/${bindingId}`, { signal }),
    enabled: Boolean(bindingId),
  });
}

export function useRuns(filters: RunFilters) {
  return useQuery({
    queryKey: queryKeys.runs(filters),
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      if (filters.providerId) params.set("provider_id", filters.providerId);
      if (filters.status) params.set("status", filters.status);
      if (filters.mediaType) params.set("media_type", filters.mediaType);
      params.set("page_size", "100");
      const payload = await apiFetch<{ items: Run[]; total: number }>(
        `/runs?${params.toString()}`,
        { signal },
      );
      return payload;
    },
  });
}

export function usePreview(previewId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.preview(previewId ?? ""),
    queryFn: ({ signal }) =>
      apiFetch<Preview>(`/previews/${previewId}`, { signal }),
    enabled: Boolean(previewId),
    refetchInterval: (query) =>
      query.state.data?.state === "RUNNING" ? 2_000 : false,
    refetchIntervalInBackground: false,
  });
}

export function useRun(runId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.run(runId ?? ""),
    queryFn: ({ signal }) => apiFetch<Run>(`/runs/${runId}`, { signal }),
    enabled: Boolean(runId),
    refetchInterval: (query) =>
      isPollingRun(query.state.data?.status) ? 2_000 : false,
    refetchIntervalInBackground: false,
    // Specifica fase 1 §2.4: il refresh al focus è attivo solo per i
    // run in corso, così tornando sul tab lo stato non resta indietro fino al tick.
    refetchOnWindowFocus: true,
  });
}

export function useRunOperations(runId: string | undefined, runIsActive = false) {
  return useQuery({
    queryKey: queryKeys.runOperations(runId ?? ""),
    queryFn: async ({ signal }) => {
      const payload = await apiFetch<OperationList>(
        `/runs/${runId}/operations`,
        { signal },
      );
      return pageItems<Operation>(payload);
    },
    enabled: Boolean(runId),
    refetchInterval: runIsActive ? 2_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
}

export function useSettings() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: async ({ signal }): Promise<AppSettings> => {
      const payload = await apiFetch<SettingsOut>("/settings", { signal });
      return settingsFromItems(payload.items);
    },
  });
}

export function useNotificationChannels() {
  return useQuery({
    queryKey: queryKeys.notificationChannels,
    queryFn: async ({ signal }) => {
      const payload = await apiFetch<NotificationChannelList>(
        "/notifications/channels",
        { signal },
      );
      return pageItems<NotificationChannel>(payload);
    },
  });
}

/**
 * `GET /api/system/status` è in rollout: un 404 (endpoint non ancora presente)
 * significa "stato sconosciuto", non un errore da mostrare all'utente.
 */
export function useSystemStatus() {
  return useQuery({
    queryKey: queryKeys.systemStatus,
    queryFn: async ({ signal }): Promise<SystemStatus | null> => {
      try {
        return await apiFetch<SystemStatus>("/system/status", { signal });
      } catch (error) {
        if (isApiError(error) && error.status === 404) return null;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useCredentials() {
  return useQuery({
    queryKey: queryKeys.credentials,
    queryFn: async ({ signal }) => {
      const payload = await apiFetch<CredentialList>("/credentials", { signal });
      return pageItems<Credential>(payload);
    },
  });
}


/** Item correnti di una collezione statica (snapshot materializzato). */
export function useStaticItems(collectionId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.staticItems(collectionId ?? ""),
    queryFn: ({ signal }) =>
      apiFetch<StaticItemsResponse>(`/collections/${collectionId}/items`, { signal }),
    enabled: Boolean(collectionId),
  });
}

/**
 * Item di più collezioni statiche in parallelo: serve alla pagina Sorgenti per
 * mostrare "già presente" su ciascuna destinazione senza una chiamata per riga.
 */
export function useStaticItemsMany(collectionIds: readonly string[]) {
  return useQueries({
    queries: collectionIds.map((id) => ({
      queryKey: queryKeys.staticItems(id),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiFetch<StaticItemsResponse>(`/collections/${id}/items`, { signal }),
    })),
  });
}

/** Ricerca titoli su una sorgente (TMDb film/serie o TVDB serie). */
export function useSourceSearch(
  source: "tmdb" | "tvdb" | "justwatch" | null,
  query: string,
  mediaType: string,
  page = 1,
) {
  const needle = query.trim();
  return useQuery({
    queryKey: queryKeys.sourceSearch(source ?? "", needle, mediaType, page),
    queryFn: ({ signal }) => {
      if (source === "tvdb") {
        return apiFetch<SourceSearchResponse>(
          `/sources/tvdb/search?q=${encodeURIComponent(needle)}`,
          { signal },
        );
      }
      if (source === "justwatch") {
        return apiFetch<SourceSearchResponse>(
          `/sources/justwatch/search?q=${encodeURIComponent(needle)}`,
          { signal },
        );
      }
      return apiFetch<SourceSearchResponse>(
        `/sources/tmdb/search?q=${encodeURIComponent(needle)}&media_type=${mediaType}&page=${page}`,
        { signal },
      );
    },
    enabled: Boolean(source) && needle.length >= 2,
  });
}
