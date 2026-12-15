// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "../api/client";
import { queryKeys } from "../api/query-keys";
import * as queries from "./queries";
import * as mutations from "./mutations";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, apiFetch: vi.fn() };
});

const apiMock = vi.mocked(apiFetch);

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function setup(value: unknown = { items: [] }) {
  apiMock.mockReset();
  apiMock.mockResolvedValue(value as never);
}

describe("query hooks", () => {
  beforeEach(() => setup());

  const cases: [string, () => unknown][] = [
    ["useSession", () => queries.useSession()],
    ["useDashboard", () => queries.useDashboard()],
    ["useCatalogChanges", () => queries.useCatalogChanges({ window: "24h" })],
    ["useProviders", () => queries.useProviders("IT")],
    ["useSources", () => queries.useSources()],
    ["useCollections", () => queries.useCollections({ mediaType: "MOVIE", isActive: "true" })],
    ["useGenres", () => queries.useGenres("MOVIE")],
    ["useCollection", () => queries.useCollection("c1")],
    ["useCollectionSnapshots", () => queries.useCollectionSnapshots("c1")],
    ["useCollectionEpisodeEvents", () => queries.useCollectionEpisodeEvents("c1", 10)],
    ["useSnapshotItems", () => queries.useSnapshotItems("s1", 10, "search")],
    ["useTargets", () => queries.useTargets("MOVIE")],
    ["useBindings", () => queries.useBindings()],
    ["useBinding", () => queries.useBinding("b1")],
    ["useRuns", () => queries.useRuns({ status: "FAILED", providerId: "p1", mediaType: "SHOW" })],
    ["usePreview", () => queries.usePreview("p1")],
    ["useRun", () => queries.useRun("r1")],
    ["useRunOperations", () => queries.useRunOperations("r1", true)],
    ["useSettings", () => queries.useSettings()],
    ["useNotificationChannels", () => queries.useNotificationChannels()],
    ["useSystemStatus", () => queries.useSystemStatus()],
    ["useCredentials", () => queries.useCredentials()],
    ["useStaticItems", () => queries.useStaticItems("c1")],
    ["useSourceSearch tmdb", () => queries.useSourceSearch("tmdb", "matrix", "MOVIE")],
    ["useSourceSearch tvdb", () => queries.useSourceSearch("tvdb", "matrix", "SHOW")],
    ["useSourceSearch justwatch", () => queries.useSourceSearch("justwatch", "matrix", "")],
  ];

  it.each(cases)("%s esegue la query", async (_name, call) => {
    const { result } = renderHook(() => call(), { wrapper });
    await waitFor(() => expect((result.current as { isFetched: boolean }).isFetched).toBe(true));
    expect(apiMock).toHaveBeenCalled();
  });

  it("useSystemStatus rilancia gli errori non 404", async () => {
    apiMock.mockRejectedValueOnce(
      new ApiError({ status: 500, code: "INTERNAL", category: "INTERNAL", message: "no", retryable: true }),
    );
    const { result } = renderHook(() => queries.useSystemStatus(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it("useSystemStatus tratta il 404 come assenza di stato", async () => {
    apiMock.mockRejectedValueOnce(
      new ApiError({ status: 404, code: "NOT_FOUND", category: "VALIDATION", message: "no", retryable: false }),
    );
    const { result } = renderHook(() => queries.useSystemStatus(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeNull());
  });

  it("disabilita le query senza id", () => {
    const { result } = renderHook(() => queries.useCollection(undefined), { wrapper });
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("useStaticItemsMany interroga tutte le collezioni statiche", async () => {
    apiMock.mockResolvedValue({ items: [], items_count: 0 } as never);
    const { result } = renderHook(() => queries.useStaticItemsMany(["c1", "c2"]), { wrapper });
    await waitFor(() => expect(result.current.every((q) => q.isFetched)).toBe(true));
    expect(apiMock).toHaveBeenCalledTimes(2);
    expect(apiMock).toHaveBeenCalledWith("/collections/c1/items", expect.anything());
  });

  it("useSourceSearch resta ferma sotto i 2 caratteri", () => {
    const { result } = renderHook(() => queries.useSourceSearch("tmdb", "m", "MOVIE"), {
      wrapper,
    });
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("useBindings filtra per collezione e scorre tutte le pagine", async () => {
    apiMock.mockReset();
    apiMock
      .mockResolvedValueOnce({
        items: [{ id: "b1" }],
        total: 2,
        page: 1,
        page_size: 100,
        has_more: true,
      } as never)
      .mockResolvedValueOnce({
        items: [{ id: "b2" }],
        total: 2,
        page: 2,
        page_size: 100,
        has_more: false,
      } as never);
    const { result } = renderHook(() => queries.useBindings({ collectionId: "c1" }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(apiMock).toHaveBeenCalledTimes(2);
    expect(apiMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("collection_id=c1"),
      expect.anything(),
    );
    expect(apiMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("page=2"),
      expect.anything(),
    );
  });

  it("useBindings inoltra target e stato abilitato come filtri", async () => {
    const { result } = renderHook(
      () => queries.useBindings({ targetId: "t1", enabled: true }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isFetched).toBe(true));
    expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining("target_id=t1"),
      expect.anything(),
    );
    expect(apiMock).toHaveBeenCalledWith(
      expect.stringContaining("enabled=true"),
      expect.anything(),
    );
  });
});

describe("mutation hooks", () => {
  beforeEach(() => setup({ items: [] }));

  const cases: [string, () => unknown, unknown][] = [
    ["useLogin", () => mutations.useLogin(), { email: "a@b.c", password: "secret" }],
    ["useLogout", () => mutations.useLogout(), undefined],
    ["useBootstrap", () => mutations.useBootstrap(), { token: "t", email: "a@b.c", password: "secret" }],
    ["useAcquireCollection", () => mutations.useAcquireCollection("c1"), undefined],
    ["useCreateTarget", () => mutations.useCreateTarget(), { name: "List", private: false, media_type: "MOVIE" }],
    ["useCreateCollection", () => mutations.useCreateCollection(), { name: "Coll", slug: "coll" }],
    ["useUpdateCollection", () => mutations.useUpdateCollection("c1"), { name: "Coll" }],
    ["useHealthcheckSource", () => mutations.useHealthcheckSource("s1"), undefined],
    ["useCreatePreview", () => mutations.useCreatePreview(), { collection_id: "c1" }],
    ["useCreateBinding", () => mutations.useCreateBinding(), { collection_id: "c1", target_id: "t1" }],
    ["useUpdateBinding", () => mutations.useUpdateBinding("b1"), { enabled: true }],
    ["useApproveRun", () => mutations.useApproveRun("r1"), { plan_hash: "x" }],
    ["useCancelRun", () => mutations.useCancelRun("r1"), undefined],
    ["useStartRun", () => mutations.useStartRun(), { bindingId: "b1", dryRun: true }],
    ["useUpdateSettings", () => mutations.useUpdateSettings(), { defaultSource: "justwatch" }],
    ["useCreateNotificationChannel", () => mutations.useCreateNotificationChannel(), { name: "n", kind: "WEBHOOK" }],
    ["useUpdateNotificationChannel", () => mutations.useUpdateNotificationChannel("n1"), { name: "n" }],
    ["useDeleteNotificationChannel", () => mutations.useDeleteNotificationChannel(), "n1"],
    ["useTestNotificationChannel", () => mutations.useTestNotificationChannel(), "n1"],
    ["useSaveCredential", () => mutations.useSaveCredential("TMDB"), "secret"],
    ["useDeleteCredential", () => mutations.useDeleteCredential("TMDB"), undefined],
    ["useVerifyCredential", () => mutations.useVerifyCredential("TMDB"), undefined],
    ["useAddStaticItems", () => mutations.useAddStaticItems("c1"), [{ media_type: "MOVIE", tmdb_id: 1 }]],
    ["useRemoveStaticItems", () => mutations.useRemoveStaticItems("c1"), ["m1"]],
    ["useReorderStaticItems", () => mutations.useReorderStaticItems("c1"), ["m1"]],
    [
      "useAddStaticItemsAny",
      () => mutations.useAddStaticItemsAny(),
      { collectionId: "c1", items: [{ media_type: "MOVIE", tmdb_id: 1 }] },
    ],
  ];

  it.each(cases)("%s invalida le query", async (_name, hook, payload) => {
    const { result } = renderHook(() => hook(), { wrapper });
    await act(async () => {
      await (result.current as unknown as { mutateAsync: (arg?: unknown) => Promise<unknown> })
        .mutateAsync(payload);
    });
    expect(apiMock).toHaveBeenCalled();
  });

  it("useAcquireProviderCollections acquisisce in sequenza e invalida anche con fallimenti parziali", async () => {
    apiMock.mockReset();
    apiMock
      .mockResolvedValueOnce({ job_id: "j1", collection_id: "c1", status: "QUEUED" } as never)
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ job_id: "j3", collection_id: "c3", status: "QUEUED" } as never);
    const invalidateSpy = vi.spyOn(QueryClient.prototype, "invalidateQueries");
    const { result } = renderHook(() => mutations.useAcquireProviderCollections(), { wrapper });
    let outcome: Awaited<ReturnType<typeof result.current.mutateAsync>> | undefined;
    await act(async () => {
      outcome = await result.current.mutateAsync(["c1", "c2", "c3"]);
    });
    expect(apiMock).toHaveBeenCalledTimes(3);
    expect(apiMock.mock.calls.map((call) => call[0])).toEqual([
      "/collections/c1/acquire",
      "/collections/c2/acquire",
      "/collections/c3/acquire",
    ]);
    expect(outcome?.results).toHaveLength(2);
    expect(outcome?.failed).toEqual([{ collectionId: "c2", message: "boom" }]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.collection("c1") });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.collection("c2") });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.dashboard });
    invalidateSpy.mockRestore();
  });
});


describe("collezioni statiche: aggiornamenti ottimistici", () => {
  const seed = {
    collection_id: "c1",
    snapshot_id: "s1",
    items_count: 2,
    added: 0,
    skipped: 0,
    removed: 0,
    reordered: false,
    items: [
      { media_id: "m1", position: 0, title: "Alfa" },
      { media_id: "m2", position: 1, title: "Beta" },
    ],
  };

  function localWrapper() {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    client.setQueryData(queryKeys.staticItems("c1"), seed);
    const Wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { client, Wrapper };
  }

  it("remove toglie subito dalla cache", async () => {
    apiMock.mockReset();
    let resolve!: (value: unknown) => void;
    apiMock.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }) as never,
    );
    const { client, Wrapper } = localWrapper();
    const { result } = renderHook(() => mutations.useRemoveStaticItems("c1"), {
      wrapper: Wrapper,
    });
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync(["m1"]);
    });
    const optimistic = client.getQueryData(queryKeys.staticItems("c1")) as typeof seed;
    expect(optimistic.items.map((item) => item.media_id)).toEqual(["m2"]);
    expect(optimistic.items_count).toBe(1);
    await act(async () => {
      resolve({ ...seed, items: [seed.items[1]], items_count: 1, removed: 1 });
      await pending;
    });
    expect(apiMock).toHaveBeenCalledWith(
      "/collections/c1/items",
      expect.objectContaining({ method: "DELETE" }),
    );
  });

  it("reorder applica subito l'ordine richiesto", async () => {
    apiMock.mockReset();
    let resolve!: (value: unknown) => void;
    apiMock.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }) as never,
    );
    const { client, Wrapper } = localWrapper();
    const { result } = renderHook(() => mutations.useReorderStaticItems("c1"), {
      wrapper: Wrapper,
    });
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync(["m2", "m1"]);
    });
    const optimistic = client.getQueryData(queryKeys.staticItems("c1")) as typeof seed;
    expect(optimistic.items.map((item) => item.media_id)).toEqual(["m2", "m1"]);
    expect(optimistic.items[0].position).toBe(0);
    await act(async () => {
      resolve({ ...seed, items: [seed.items[1], seed.items[0]], reordered: true });
      await pending;
    });
    expect(apiMock).toHaveBeenCalledWith(
      "/collections/c1/items/order",
      expect.objectContaining({ method: "PUT" }),
    );
  });
});
