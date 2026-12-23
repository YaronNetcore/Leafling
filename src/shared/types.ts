// Shared domain types (client + Worker). All records sync through the generic
// record store (entity + id + JSON data) with server-assigned revisions.

export type Status = "rooting" | "seedling" | "plant" | "sick";
export type LightCat = "low" | "medium" | "bright_indirect" | "direct";
export type Confidence = "known" | "likely" | "possible" | "insufficient";
export type DatePrecision = "exact" | "day" | "unknown";

export type Entity = "plant" | "event" | "location" | "light" | "photo" | "wishlist" | "health" | "profile" | "reminder" | "chat" | "message" | "substrate" | "op";

export interface BaseRecord {
  id: string;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
  /** Server revision of the last synced state (client-side bookkeeping only). */
  _rev?: number;
}

export interface Plant extends BaseRecord {
  speciesId: string | null;
  scientificName: string;
  commonName: string;
  ordinal: number;
  nickname?: string | null;
  status: Status;
  locationId?: string | null;
  potDiameterCm?: number | null;
  potMaterial?: string | null;
  drainage?: boolean | null;
  substrate?: string | null;
  acquiredAt?: string | null;
  acquiredPrecision?: DatePrecision;
  sowDate?: string | null;
  seedCount?: number | null;
  germinatedCount?: number | null;
  sowingType?: "one_cell" | "multiple_cells" | "direct" | null;
  propagationMethod?: string | null;
  propagationStart?: string | null;
  rootState?: "none" | "started" | "growing" | "problem" | null;
  cuttingCount?: number | null;
  mainPhotoId?: string | null;
  favorite?: boolean;
  archivedAt?: string | null;
  note?: string | null;
  // ---- Leafling 2.0 collection fields (all optional; older records are classified by shared/collection.ts) ----
  /** Collection type (usually the genus), as the user named it. Missing on older records → derived. */
  typeName?: string | null;
  /** Latin genus of the type when known (keeps the type's grouping stable when its display name is renamed). */
  genus?: string | null;
  /** Variety within the type. Missing on older records → derived. Empty string = no specific variety. */
  variety?: string | null;
  /** Purchase price in ILS. null/undefined = unknown (never the same as 0). */
  purchasePrice?: number | null;
  /** Store or purchase source. */
  store?: string | null;
}

export type EventType =
  | "soil_check" | "watering" | "fertilizing" | "fertilizer_skipped" | "repot" | "pot_changed"
  | "substrate_changed" | "location_changed" | "status_changed" | "pruning" | "note" | "milestone"
  | "photo_added" | "sowing" | "germination_update" | "propagation_started" | "root_check"
  | "water_change" | "diagnosis" | "treatment_started" | "treatment_ended" | "task_postponed"
  | "measurement" | "plant_created" | "reminder_done" | "propagation_completed" | "pest_treatment" | "type_changed";

export interface PlantEvent extends BaseRecord {
  plantId: string;
  type: EventType;
  occurredAt: string;
  precision?: DatePrecision;
  payload: Record<string, unknown>;
  source: "user" | "system" | "ai_confirmed";
  inJournal: boolean;
  inHistory: boolean;
}

export interface Location extends BaseRecord {
  name: string;
  kind: "indoor" | "outdoor";
  windowDirection?: "north" | "south" | "east" | "west" | null;
  windowDistance?: "on_sill" | "near" | "middle" | "far" | null;
  directSun?: "none" | "morning" | "afternoon" | "most_day" | null;
  ac?: boolean | null;
  outdoorExposure?: "full_sun" | "partial" | "shade" | null;
  lightCategory?: LightCat | null;
}

/**
 * One light observation. Since 2026-10 the Light Meter measures automatically and continuously: "camera_live_auto"
 * (category from shadow contrast/sharpness in the live camera's target circle, or the camera's dark limit; see
 * shared/light.ts). Earlier readings: "camera_live_dark" (the live
 * camera stayed dark at its sensitivity limit → low light) or "camera_live_user" (the user named the light she
 * saw in the spot, guided by the hand-shadow test, because auto-exposed frames cannot tell). Older methods
 * ("camera_exposure" photo EXIF, "user_choice", …) are kept only so existing records still display.
 * Linked to a plant and/or a location.
 */
export interface LightReading extends BaseRecord {
  locationId?: string | null;
  plantId?: string | null;
  measuredAt: string;
  method: "camera_live_auto" | "camera_live_dark" | "camera_live_user" | "camera_exposure" | "user_choice" | "manual_lux" | "questionnaire" | "camera_relative";
  lux?: number | null; // legacy manual entries only; never produced by the camera estimate
  category: LightCat;
  estimate?: boolean;
  timeOfDay?: "morning" | "noon" | "afternoon" | null;
  /** Automatic live reading (camera_live_auto): how sure the category is. */
  confidence?: "high" | "medium" | "low" | null;
  /**
   * Automatic live reading: the RELATIVE signals it was derived from (lit/shadow ratio in the target circle, edge
   * sharpness, camera at its dark limit, "no clear shadow"). Never lux; no image is ever stored.
   */
  relative?: { shadowContrast: number; edgeSharpness: number; dark: boolean; noShadow: boolean; algorithm: string } | null;
}

export interface Photo extends BaseRecord {
  plantId?: string | null;
  capturedAt?: string | null;
  capturedSource: "exif" | "user" | "upload" | "unknown";
  mime: string;
  size: number;
  sha256: string;
  crc32: string;
  width: number;
  height: number;
  uploadState: "pending" | "uploaded" | "failed";
  inJournal: boolean;
  note?: string | null;
  /** Photo of a wishlist item (not of a plant). */
  wishlistId?: string | null;
}

export interface WishlistItem extends BaseRecord {
  /** Catalog id when picked from the naming database (older items always have one). */
  speciesId?: string | null;
  typeName?: string | null;
  variety?: string | null;
  scientificName?: string | null;
  /** Estimated price in ILS; null = unknown. */
  estimatedPrice?: number | null;
  photoId?: string | null;
  note?: string | null;
  /** Set when the item was transferred into the collection (it then leaves the active wishlist). */
  purchasedAt?: string | null;
  plantId?: string | null;
}

export interface HealthCase extends BaseRecord {
  plantId: string;
  title: string;
  state: "active" | "monitoring" | "resolved";
  source: "ai" | "professional" | "user";
  likelyCause?: string | null;
  confidence?: Confidence | null;
  notes?: string | null;
  openedAt: string;
  resolvedAt?: string | null;
}

export interface Reminder extends BaseRecord {
  plantId: string;
  kind: "rotate" | "support" | "inspect" | "custom";
  text: string;
  everyDays?: number | null;
  nextAt: string;
  active: boolean;
  important?: boolean;
  /** "ai_confirmed" when created from a confirmed AI Botanist card. */
  source?: "user" | "ai_confirmed";
  /** Reminders created together for several plants (one AI Botanist card) — shown as ONE grouped item in Today, completed per plant. */
  groupId?: string | null;
}

/** One individual animal. Several pets of the same kind are allowed. `id` is missing only on pre-2026-10 profiles (see shared/pets.ts normalizePets). */
export interface PetEntry { id?: string; kind: PetKind; name?: string | null }
export type PetKind = "dog" | "cat" | "bird" | "rabbit" | "rodent" | "reptile" | "other";

export interface Profile extends BaseRecord {
  id: "me";
  country?: string | null;
  region?: string | null;
  city?: string | null;
  pets: PetEntry[];
  interests: string[];
  places: string[];
  experience?: "beginner" | "some" | "experienced" | "expert" | null;
  help: Record<string, boolean>;
  notificationsOptIn?: boolean;
  onboardingStep: number;
  onboardingDone: boolean;
  welcomeSeen?: boolean;
  theme?: "system" | "light" | "dark";
  // ---- Leafling 2.0 preferences ----
  displayName?: string | null;
  collectionView?: "type" | "location";
  defaultSort?: CollectionSort;
  hidePrices?: boolean;
  /** Representative photos chosen by the user: type key / variety key → photo id. */
  representatives?: { types?: Record<string, string>; varieties?: Record<string, string> };
}

export type CollectionSort = "recent" | "name" | "purchaseDate" | "purchasePrice" | "count";

/** User-managed substrate names (plants keep the name as text in `Plant.substrate`). */
export interface Substrate extends BaseRecord { name: string }

/**
 * One executed collection operation (manual or AI-confirmed). Written ONLY by the server, in the same atomic
 * write as the records it changed, so it is the audit trail, the AI action history and the undo information.
 */
export interface OpRecord extends BaseRecord {
  kind: string;
  source: "manual" | "ai";
  status: "done" | "undone";
  at: string;
  summary: string;
  /** What the user asked (AI only). */
  request?: string | null;
  affected: { plants: number; records: number };
  plantIds: string[];
  /** Undo data: records this op created, and previous field values of records it changed. */
  undo: { created: { entity: Entity; id: string }[]; changed: { entity: Entity; id: string; before: Record<string, unknown>; after: Record<string, unknown> }[] } | null;
  undoneAt?: string | null;
  undoneBy?: string | null;
}

/**
 * AI Botanist conversation (one per plant, or general). Written by the server when a message is sent; the
 * client may only rename or delete it (deletedAt). Belongs to the signed-in user like every record.
 */
export interface Chat extends BaseRecord {
  plantId: string | null;
  title: string;
  lastMessageAt: string;
}

/**
 * One chat message. Written ONLY by the server (the client cannot push "message" records), so an answer is
 * stored exactly once: id of the answer = `${userMessageId}-a`. `status` is honest about interrupted answers.
 */
export interface ChatMessage extends BaseRecord {
  chatId: string;
  plantId: string | null;
  role: "user" | "assistant";
  text: string;
  at: string;
  status: "complete" | "partial";
  /** Number of images attached to this (user) message; served from R2 via /api/v1/chat/attachments. */
  attachments?: number;
  replyTo?: string;
  /** Assistant confirmation card (worker/assistant.ts) — the server-validated proposal the user confirms or cancels. */
  proposal?: Record<string, unknown> | null;
  /** This message asked a short question about an action request; the next message answers it. */
  clarify?: { question: string; original: string } | null;
  /** The result message written together with the last records of a confirmed card. */
  actionResult?: { proposalId: string; status: string };
}

export interface Mutation {
  mutationId: string;
  entity: Entity;
  recordId: string;
  patch: Record<string, unknown>;
  baseRev: number;
  clientTime: string;
  deviceId: string;
}

export interface MutationResult {
  mutationId: string;
  entity: Entity;
  recordId: string;
  baseRev: number;
  result: "applied" | "applied_with_conflict" | "noop" | `duplicate:${string}`;
  appliedRev: number | null;
  conflicts: number;
}

export interface PulledRecord { entity: Entity; id: string; data: Record<string, unknown>; rev: number }
