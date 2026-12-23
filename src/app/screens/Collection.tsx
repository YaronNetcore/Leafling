import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  activeFilterCount, groupByLocation, groupByType, matchesFilters, matchesQuery, sortGroups, sortPlants, type CollectionPlant,
} from "../../shared/collection.ts";
import { useCollection, useLocations, usePhotos, useProfile } from "../data/store.ts";
import { applyDefaults, recordVisit, setUi, useScreenContext, useScrollMemory, useUi, useVisits } from "../data/ui-state.ts";
import {
  FilterSheet, GlobalTreatments, GroupCard, PlantCard, RepresentativePicker, SearchBar, SelectionBar, VarietyAccordion, countLine, plural, representativePhoto,
} from "../ui/collection.tsx";
import { Icon } from "../ui/icons.tsx";
import { BackButton, Button, Chip, EmptyState, IconButton, Logo, Segmented, TopBar, cx } from "../ui/ui.tsx";

// האוסף שלי. Routes: "/" (all), "/type/:key" (one collection type: its varieties as accordions),
// "/location/:id" (one location; "none" = ללא מיקום). Section order: header · title · counts · search + filters ·
// the three global treatment buttons · view mode · category chips · content.

export default function Collection() {
  const nav = useNavigate();
  const params = useParams();
  const typeKey = params.key ? decodeURIComponent(params.key) : null;
  const locId = params.id ? decodeURIComponent(params.id) : null;
  const items = useCollection();
  const locations = useLocations();
  const photos = usePhotos();
  const profile = useProfile();
  const ui = useUi();
  const visits = useVisits();
  const [filters, setFilters] = useState(false);
  const [pickType, setPickType] = useState(false);
  const hidePrices = Boolean(profile?.hidePrices);
  useEffect(() => { if (profile !== undefined) applyDefaults(profile?.collectionView, profile?.defaultSort); }, [profile]);
  useEffect(() => { if (typeKey) void recordVisit(typeKey); }, [typeKey]);
  useEffect(() => { if (locId) void recordVisit(`loc:${locId}`); }, [locId]);
  useScreenContext({ screen: typeKey ? "type" : locId ? "location" : "collection", typeKey, locationId: locId === "none" ? null : locId });
  const ready = items !== undefined && locations !== undefined;
  useScrollMemory(`collection:${typeKey ?? ""}:${locId ?? ""}:${ui.view}`, ready);

  const all = items ?? [];
  const locs = locations ?? [];
  const knownLocs = useMemo(() => new Set(locs.map((l) => l.id)), [locs]);
  const types = useMemo(() => groupByType(all), [all]);
  const filterCount = activeFilterCount(ui.filters);
  const searching = Boolean(ui.query.trim()) || filterCount > 0;
  const matches = useMemo(() => all.filter((i) => matchesQuery(i, ui.query) && matchesFilters(i, ui.filters, knownLocs)), [all, ui.query, ui.filters, knownLocs]);
  const view = locId ? "location" : typeKey ? "type" : ui.view;
  const reps = profile?.representatives ?? {};

  if (!ready) return <div className="space-y-3 p-4"><div className="skeleton h-10 rounded-2xl" /><div className="skeleton h-14 rounded-2xl" /><div className="grid grid-cols-2 gap-3"><div className="skeleton aspect-[4/5] rounded-card" /><div className="skeleton aspect-[4/5] rounded-card" /></div></div>;

  const varietyCount = types.reduce((n, t) => n + t.varieties.length, 0);
  const sortedTypes = sortGroups(types, ui.sort === "count" ? "count" : ui.sort, ui.dir, visits);
  const plantSort = ui.sort === "name" || ui.sort === "purchaseDate" || ui.sort === "purchasePrice" ? ui.sort : "name";
  const sortedPlants = (xs: CollectionPlant[]) => sortPlants(xs, plantSort, ui.sort === "recent" || ui.sort === "count" ? "asc" : ui.dir);

  const currentType = typeKey ? types.find((t) => t.key === typeKey) : null;
  const locGroups = groupByLocation(all, locs);
  const sortedLocGroups = [...locGroups].sort((a, b) => {
    if (ui.sort === "recent") { const x = visits[`loc:${a.id ?? "none"}`] ?? "", y = visits[`loc:${b.id ?? "none"}`] ?? ""; return y.localeCompare(x) || a.label.localeCompare(b.label, "he"); }
    if (ui.sort === "count") return (b.plants.length - a.plants.length) * (ui.dir === "asc" ? -1 : 1);
    return a.label.localeCompare(b.label, "he");
  });
  const currentLoc = locId ? locGroups.find((g) => (g.id ?? "none") === locId) : null;
  const scopeIds = (currentType ? currentType.plants : currentLoc ? currentLoc.plants : searching ? matches : all).map((i) => i.plant.id);

  return (
    <div data-testid="collection">
      <SelectionBar scopeIds={scopeIds} scopeLabel={currentType ? "בחירת כל הסוג" : currentLoc ? "בחירת כל המיקום" : searching ? "בחירת כל התוצאות" : "בחירת כל האוסף"} />
      <TopBar
        start={<IconButton icon="settings" label="הגדרות" onClick={() => nav("/settings")} data-testid="open-settings" />}
        center={<Logo />}
        end={<IconButton icon={ui.selecting ? "x" : "checkSquare"} label={ui.selecting ? "יציאה ממצב בחירה" : "בחירת צמחים לעריכה מרובה"} data-testid="select-mode" onClick={() => setUi((s) => ({ selecting: !s.selecting, selected: [] }))} />}
      />
      <div className="px-4 pt-2">
        <h1 className="display text-[30px] text-ink">האוסף שלי</h1>
        <p className="mt-1 text-[15px] text-muted" data-testid="summary">
          {plural(all.length, "צמח אחד", "צמחים")} · {plural(types.length, "סוג אחד", "סוגים")} · {plural(varietyCount, "זן אחד", "זנים")}
        </p>
      </div>
      <div className="mt-4 space-y-3">
        <SearchBar onFilters={() => setFilters(true)} filterCount={filterCount} />
        <GlobalTreatments total={all.length} />
        <div className="px-4">
          <Segmented label="תצוגת האוסף" value={view} onChange={(v) => { setUi({ view: v }); if (typeKey || locId) nav("/"); }} options={[{ id: "type", label: "לפי סוג" }, { id: "location", label: "לפי מיקום" }]} />
        </div>
        {/* category chips (dynamic, only non-empty) */}
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-0.5" role="tablist" aria-label={view === "type" ? "סוגים" : "מיקומים"} data-testid="category-chips">
          <Chip selected={!typeKey && !locId} onClick={() => nav("/")}>הכול</Chip>
          {view === "type"
            ? sortedTypes.map((t) => <Chip key={t.key} selected={t.key === typeKey} count={t.plants.length} onClick={() => nav(`/type/${encodeURIComponent(t.key)}`)}><bdi>{t.label}</bdi></Chip>)
            : sortedLocGroups.filter((g) => g.plants.length).map((g) => <Chip key={g.id ?? "none"} selected={(g.id ?? "none") === locId} count={g.plants.length} onClick={() => nav(`/location/${encodeURIComponent(g.id ?? "none")}`)}>{g.label}</Chip>)}
        </div>
      </div>

      <main className="mt-4 px-4">
        {!all.length ? (
          <EmptyState title="האוסף עוד ריק" text="כאן יופיעו הצמחים שלך, מקובצים לפי סוג וזן." action={<Button icon="plus" onClick={() => nav("/add")}>הוספת הצמח הראשון</Button>} />
        ) : currentType ? (
          <TypeDetail type={currentType} photos={photos} reps={reps} hidePrices={hidePrices} onPickRep={() => setPickType(true)} sortedPlants={sortedPlants} searching={searching} matches={matches} />
        ) : typeKey ? (
          <EmptyState title="הסוג הזה כבר לא באוסף" action={<Button variant="secondary" onClick={() => nav("/")}>לכל האוסף</Button>} />
        ) : currentLoc ? (
          <div>
            <div className="mb-3 flex items-center gap-2"><BackButton to="/" /><h2 className="display text-[24px] text-ink">{currentLoc.label}</h2><span className="text-muted">· {plural(currentLoc.plants.length, "צמח אחד", "צמחים")}</span></div>
            {(searching ? currentLoc.plants.filter((i) => matches.includes(i)) : currentLoc.plants).length ? (
              <div className="grid grid-cols-2 gap-3">{sortedPlants(searching ? currentLoc.plants.filter((i) => matches.includes(i)) : currentLoc.plants).map((i) => <PlantCard key={i.plant.id} item={i} photos={photos} hidePrices={hidePrices} />)}</div>
            ) : <EmptyState title={searching ? "אין תוצאות במיקום הזה" : "אין צמחים במיקום הזה"} action={searching ? <Button variant="secondary" onClick={() => setUi({ query: "", filters: {} })}>ניקוי חיפוש וסינון</Button> : undefined} />}
          </div>
        ) : locId ? (
          <EmptyState title="המיקום לא נמצא" action={<Button variant="secondary" onClick={() => nav("/")}>לכל האוסף</Button>} />
        ) : searching ? (
          matches.length ? (
            <div>
              <p className="mb-2 px-1 text-[14px] text-muted" aria-live="polite">{plural(matches.length, "תוצאה אחת", "תוצאות")}</p>
              <div className="grid grid-cols-2 gap-3" data-testid="results">{sortedPlants(matches).map((i) => <PlantCard key={i.plant.id} item={i} photos={photos} hidePrices={hidePrices} showPrice={ui.sort === "purchasePrice"} />)}</div>
            </div>
          ) : <EmptyState icon="search" title="לא נמצאו צמחים" text="אפשר לנסות מילה אחרת או לנקות את הסינון." action={<Button variant="secondary" onClick={() => setUi({ query: "", filters: {} })}>ניקוי חיפוש וסינון</Button>} />
        ) : view === "type" ? (
          <div className="grid grid-cols-2 gap-3" data-testid="type-grid">
            {sortedTypes.map((t) => (
              <GroupCard key={t.key} testid="type-card" title={t.label} sub={countLine(t.plants.length, t.varieties.length)} photoId={representativePhoto(t.plants, photos, reps.types?.[t.key])}
                onClick={() => nav(`/type/${encodeURIComponent(t.key)}`)} />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3" data-testid="location-grid">
            {sortedLocGroups.map((g) => (
              <GroupCard key={g.id ?? "none"} testid="location-card" title={g.label} sub={plural(g.plants.length, "צמח אחד", "צמחים")} photoId={representativePhoto(g.plants, photos)}
                onClick={() => nav(`/location/${encodeURIComponent(g.id ?? "none")}`)} />
            ))}
          </div>
        )}
      </main>
      <FilterSheet open={filters} onClose={() => setFilters(false)} items={all} locations={locs} hidePrices={hidePrices} />
      {currentType && <RepresentativePicker open={pickType} onClose={() => setPickType(false)} items={currentType.plants} photos={photos} scope="type" groupKey={currentType.key} current={reps.types?.[currentType.key] ?? null} />}
    </div>
  );
}

function TypeDetail({ type, photos, reps, hidePrices, onPickRep, sortedPlants, searching, matches }: {
  type: ReturnType<typeof groupByType>[number]; photos: ReturnType<typeof usePhotos>; reps: { types?: Record<string, string>; varieties?: Record<string, string> }; hidePrices: boolean;
  onPickRep: () => void; sortedPlants: (xs: CollectionPlant[]) => CollectionPlant[]; searching: boolean; matches: CollectionPlant[];
}) {
  const nav = useNavigate();
  const ui = useUi();
  const visible = searching ? type.varieties.map((v) => ({ ...v, plants: v.plants.filter((i) => matches.includes(i)) })).filter((v) => v.plants.length) : type.varieties;
  const varieties = sortGroups(visible, ui.sort === "recent" ? "name" : ui.sort, ui.sort === "recent" ? "asc" : ui.dir);
  useScreenContext({ screen: "type", typeKey: type.key });
  return (
    <div data-testid="type-detail">
      <div className="mb-3 flex items-center gap-3">
        <BackButton to="/" />
        <div className="min-w-0 flex-1">
          <h2 className="display truncate text-[26px] text-ink"><bdi>{type.label}</bdi></h2>
          <p className="text-[14px] text-muted">{countLine(type.plants.length, type.varieties.length)}{type.genus && <> · <span className="sci">{type.genus}</span></>}</p>
        </div>
        <IconButton icon="image" label="תמונה מייצגת לסוג" onClick={onPickRep} />
      </div>
      {!varieties.length ? <EmptyState icon="search" title="אין תוצאות בסוג הזה" /> : (
        <div className={cx("space-y-3")}>
          {varieties.map((v) => <VarietyAccordion key={v.key} group={{ ...v, plants: sortedPlants(v.plants) }} photos={photos} reps={reps.varieties} hidePrices={hidePrices} onQuickAdd={() => nav(`/add?from=${encodeURIComponent(v.plants[0].plant.id)}`)} />)}
        </div>
      )}
      <button type="button" className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong p-3 text-[15px] font-semibold text-ink" onClick={() => nav(`/add?type=${encodeURIComponent(type.label)}`)}>
        <Icon name="plus" size={18} />זן חדש בסוג הזה
      </button>
    </div>
  );
}
