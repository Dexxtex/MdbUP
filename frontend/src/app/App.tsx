import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { CountryProvider, CountryUrlSync } from "./country-context";
import { AppLayout } from "./app-layout";
import { RequireSession } from "./require-session";

const BindingEditPage = lazy(() => import("../pages/BindingEditPage"));
const BindingWizardPage = lazy(() => import("../pages/BindingWizardPage"));
const BindingsPage = lazy(() => import("../pages/BindingsPage"));
const BootstrapPage = lazy(() => import("../pages/BootstrapPage"));
const CatalogChangesPage = lazy(() => import("../pages/CatalogChangesPage"));
const CollectionDetailPage = lazy(() => import("../pages/CollectionDetailPage"));
const CollectionEditPage = lazy(() => import("../pages/CollectionEditPage"));
const CollectionsPage = lazy(() => import("../pages/CollectionsPage"));
const DashboardPage = lazy(() => import("../pages/DashboardPage"));
const HelpPage = lazy(() => import("../pages/HelpPage"));
const LoginPage = lazy(() => import("../pages/LoginPage"));
const NotFoundPage = lazy(() => import("../pages/NotFoundPage"));
const ProvidersPage = lazy(() => import("../pages/ProvidersPage"));
const RulesPage = lazy(() => import("../pages/RulesPage"));
const RunDetailPage = lazy(() => import("../pages/RunDetailPage"));
const RunsPage = lazy(() => import("../pages/RunsPage"));
const SettingsPage = lazy(() => import("../pages/SettingsPage"));
const SourcesPage = lazy(() => import("../pages/SourcesPage"));

function RouteFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page text-sm text-ink-muted">
      Caricamento…
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <CountryProvider>
        <CountryUrlSync />
        <Suspense fallback={<RouteFallback />}>
          <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/bootstrap" element={<BootstrapPage />} />
          <Route
            path="/app"
            element={
              <RequireSession>
                <AppLayout />
              </RequireSession>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="catalog-changes" element={<CatalogChangesPage />} />
            <Route path="providers" element={<ProvidersPage />} />
            <Route path="sources" element={<SourcesPage />} />
            <Route path="collections" element={<CollectionsPage />} />
            <Route path="collections/:collectionId" element={<CollectionDetailPage />} />
            <Route path="collections/new" element={<CollectionEditPage />} />
            <Route path="collections/:collectionId/edit" element={<CollectionEditPage />} />
            <Route path="bindings" element={<BindingsPage />} />
            <Route path="bindings/new" element={<BindingWizardPage />} />
            <Route path="bindings/:bindingId/edit" element={<BindingEditPage />} />
            <Route path="rules" element={<RulesPage />} />
            <Route path="runs" element={<RunsPage />} />
            <Route path="runs/:runId" element={<RunDetailPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="help" element={<HelpPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </CountryProvider>
    </BrowserRouter>
  );
}
