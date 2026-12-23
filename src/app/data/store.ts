import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";
import { buildCollection, type CollectionPlant } from "../../shared/collection.ts";
import type { ChatMessage, Location, OpRecord, Photo, Plant, PlantEvent, Profile, Substrate, WishlistItem } from "../../shared/types.ts";
import { db } from "./db.ts";
import { mutate } from "./sync.ts";

// Read side of Leafling 2.0: live queries over the signed-in user's local copy (synced from D1). Everything the
// screens show is derived from these records with shared/collection.ts — no separate counters.

const live = <T extends { deletedAt?: string | null }>(xs: T[]) => xs.filter((x) => !x.deletedAt);

export const useAllPlants = () => useLiveQuery(async () => db.plants.toArray(), [], undefined);
/** Active collection (classified + numbered). undefined while loading. */
export function useCollection(): CollectionPlant[] | undefined {
  const plants = useAllPlants();
  return useMemo(() => (plants ? buildCollection(plants) : undefined), [plants]);
}
export const usePlant = (id?: string) => useLiveQuery(async () => (id ? (await db.plants.get(id)) ?? null : null), [id], undefined);
export const usePlantEvents = (plantId?: string) =>
  useLiveQuery(async () => (plantId ? await db.events.where("plantId").equals(plantId).toArray() : []), [plantId], undefined);
export const useLocations = () => useLiveQuery(async () => live(await db.locations.toArray()).sort((a, b) => a.name.localeCompare(b.name, "he")), [], undefined) as Location[] | undefined;
export const useSubstrates = () => useLiveQuery(async () => live(await db.substrates.toArray()).sort((a, b) => a.name.localeCompare(b.name, "he")), [], undefined) as Substrate[] | undefined;
export const usePhotos = (plantId?: string) =>
  useLiveQuery(async () => (plantId ? live(await db.photos.where("plantId").equals(plantId).toArray()) : live(await db.photos.toArray())), [plantId], undefined) as Photo[] | undefined;
export const usePhoto = (id?: string | null) => useLiveQuery(async () => (id ? (await db.photos.get(id)) ?? null : null), [id], undefined);
export const useWishlist = () => useLiveQuery(async () => live(await db.wishlist.toArray()).filter((w) => !w.purchasedAt).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")), [], undefined) as WishlistItem[] | undefined;
export const useWishlistAll = () => useLiveQuery(async () => db.wishlist.toArray(), [], undefined);
export const useProfile = () => useLiveQuery(async () => (await db.profile.get("me")) ?? null, [], undefined);
export const useOps = () => useLiveQuery(async () => (await db.ops.toArray()).sort((a, b) => b.at.localeCompare(a.at)), [], undefined) as OpRecord[] | undefined;
export const useAssistantMessages = () =>
  useLiveQuery(async () => (await db.messages.where("chatId").equals("assistant").toArray()).sort((a, b) => a.at.localeCompare(b.at)), [], undefined) as ChatMessage[] | undefined;

/** Primary photo of a plant: the chosen one if it still exists, else its newest photo, else none. */
export function primaryPhotoId(plant: Pick<Plant, "id" | "mainPhotoId"> | null | undefined, photos: Photo[] | undefined): string | null {
  if (!plant) return null;
  const mine = (photos ?? []).filter((p) => p.plantId === plant.id && !p.deletedAt);
  if (plant.mainPhotoId && (mine.some((p) => p.id === plant.mainPhotoId) || !photos)) return plant.mainPhotoId;
  return mine.sort((a, b) => (b.capturedAt ?? b.createdAt).localeCompare(a.capturedAt ?? a.createdAt))[0]?.id ?? null;
}

// ---------- preferences (local-first; synced like any record) ----------
export const DEFAULT_PROFILE = { id: "me", pets: [], interests: [], places: [], help: {}, onboardingStep: 1, onboardingDone: true, theme: "system" } as unknown as Profile;
export async function saveProfile(patch: Partial<Profile>) {
  const cur = await db.profile.get("me");
  const base = cur ? {} : { ...DEFAULT_PROFILE, createdAt: new Date().toISOString() };
  return mutate<Profile>("profile", "me", { ...base, ...patch });
}

export type { PlantEvent };
