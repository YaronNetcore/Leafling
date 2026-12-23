import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { useProfile } from "./data/store.ts";
import { AssistantSheet } from "./screens/Assistant.tsx";
import Collection from "./screens/Collection.tsx";
import PlantForm from "./screens/PlantForm.tsx";
import PlantPage from "./screens/PlantPage.tsx";
import Settings, { applyTheme } from "./screens/Settings.tsx";
import Stats from "./screens/Stats.tsx";
import Wishlist, { WishlistForm } from "./screens/Wishlist.tsx";
import { ErrorBoundary } from "./ui/Recovery.tsx";
import { AssistantProvider, MainLayout } from "./ui/Shell.tsx";
import { ConfirmProvider } from "./ui/ui.tsx";

// Leafling 2.0 routes. Three primary screens (collection · wishlist · statistics); settings, plant pages and
// forms live under them. Routes of removed features (Today, Find Plant, Tools, Light Meter, Locations tab,
// Botanist, identification, diagnosis, onboarding) redirect to the collection — their data is kept.

/** A form per target: switching between /add?from=…, /add?wishlist=… or another plant's edit starts a fresh form. */
function FreshForm() {
  const { search, pathname } = useLocation();
  return <PlantForm key={`${pathname}${search}`} />;
}

function OldPlant() {
  const { id } = useParams();
  return <Navigate to={id ? `/plant/${id}` : "/"} replace />;
}

export default function App() {
  const profile = useProfile();
  const { pathname } = useLocation();
  useEffect(() => {
    applyTheme(profile?.theme ?? "system");
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme(profile?.theme ?? "system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [profile?.theme]);
  return (
    <ConfirmProvider>
      <AssistantProvider>
        <ErrorBoundary key={pathname.split("/")[1]}>
          <Routes>
            <Route element={<MainLayout withAdd />}>
              <Route path="/" element={<Collection />} />
              <Route path="/type/:key" element={<Collection />} />
              <Route path="/location/:id" element={<Collection />} />
            </Route>
            <Route element={<MainLayout />}>
              <Route path="/plant/:id" element={<PlantPage />} />
              <Route path="/plant/:id/edit" element={<FreshForm />} />
              <Route path="/add" element={<FreshForm />} />
              <Route path="/wishlist" element={<Wishlist />} />
              <Route path="/wishlist/new" element={<WishlistForm />} />
              <Route path="/wishlist/:id" element={<WishlistForm />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/settings/:section" element={<Settings />} />
            </Route>
            <Route path="/plants/new" element={<Navigate to="/add" replace />} />
            <Route path="/plants/:id" element={<OldPlant />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
        <AssistantSheet />
      </AssistantProvider>
    </ConfirmProvider>
  );
}
