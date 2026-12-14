// UC-03 Manage Venues (FR-2.1), UC-03a venue playback policy (FR-2.2) and the
// default playlist (FR-2.7). Server Actions in src/app/actions/venues.ts check
// that the caller is an ADMIN, then call these. Tested in src/lib/m78.test.ts.
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { CATEGORY_VALUES, VENUE_TYPE_VALUES } from "@/lib/categories";

export type VenueInput = {
  name: string;
  type: string;
  location: string;
  companyId: string;
  baseSlotRate: string; // "" = not set
};
export type VenueErrors = Partial<Record<keyof VenueInput | "form", string>>;
export type Result<T = undefined> = { ok: true; value: T; message?: string } | { ok: false; errors: VenueErrors };

export const MAX_DEFAULT_PLAYLIST = 10;
const fail = (errors: VenueErrors): { ok: false; errors: VenueErrors } => ({ ok: false, errors });

// ------------------------------------------------------------ validation
export function validateVenueInput(input: VenueInput): VenueErrors {
  const e: VenueErrors = {};
  const name = input.name.trim();
  if (!name) e.name = "Venue name is required.";
  else if (name.length > 120) e.name = "At most 120 characters.";
  if (!VENUE_TYPE_VALUES.includes(input.type)) e.type = "Choose a venue type.";
  if (!input.location.trim()) e.location = "Location is required.";
  else if (input.location.trim().length > 200) e.location = "At most 200 characters.";
  if (!input.companyId) e.companyId = "Choose the company that owns this venue.";
  if (input.baseSlotRate.trim()) {
    const rate = Number(input.baseSlotRate);
    if (!Number.isFinite(rate) || rate < 0) e.baseSlotRate = "Enter a number of 0 or more, or leave empty.";
  }
  return e;
}

async function checkAgainstDatabase(input: VenueInput, excludeVenueId?: number): Promise<VenueErrors> {
  const e: VenueErrors = {};
  const companyId = Number(input.companyId);
  const company = await prisma.company.findUnique({ where: { company_id: companyId } });
  if (!company || company.status !== "ACTIVE") e.companyId = "Choose an active company.";
  // 3a: the same name twice in one company is refused (deleted venues do not count)
  const same = await prisma.venue.findFirst({
    where: {
      company_id: companyId,
      name: { equals: input.name.trim(), mode: "insensitive" },
      status: { not: "DELETED" },
      ...(excludeVenueId ? { NOT: { venue_id: excludeVenueId } } : {}),
    },
  });
  if (same) e.name = "This company already has a venue with this name. Choose a different name.";
  return e;
}

function venueData(input: VenueInput) {
  return {
    name: input.name.trim(),
    type: input.type,
    location: input.location.trim(),
    company_id: Number(input.companyId),
    base_slot_rate: input.baseSlotRate.trim() ? Number(input.baseSlotRate) : null,
  };
}

async function findVisibleVenue(venueId: number) {
  const v = await prisma.venue.findUnique({ where: { venue_id: venueId } });
  return v && v.status !== "DELETED" ? v : null;
}

// ------------------------------------------------------------ read
export async function listVenues() {
  const venues = await prisma.venue.findMany({
    where: { status: { not: "DELETED" } },
    include: {
      company: true,
      _count: { select: { display_nodes: true } },
      policies: { where: { rule: "BAN" } },
    },
    orderBy: [{ company_id: "asc" }, { name: "asc" }],
  });
  return venues.map((v) => ({
    venueId: v.venue_id,
    name: v.name,
    type: v.type,
    location: v.location,
    companyName: v.company.name,
    status: v.status,
    nodes: v._count.display_nodes,
    banned: v.policies.map((p) => p.category).sort(),
  }));
}

export async function getVenueForEdit(venueId: number) {
  const v = await findVisibleVenue(venueId);
  if (!v) return null;
  return {
    venueId: v.venue_id,
    name: v.name,
    type: v.type,
    location: v.location,
    companyId: String(v.company_id),
    baseSlotRate: v.base_slot_rate === null ? "" : String(v.base_slot_rate),
  };
}

// ------------------------------------------------------------ create / edit
export async function createVenue(actorId: number, input: VenueInput): Promise<Result<number>> {
  const errors = validateVenueInput(input);
  if (Object.keys(errors).length) return fail(errors);
  const dbErrors = await checkAgainstDatabase(input);
  if (Object.keys(dbErrors).length) return fail(dbErrors);
  const venue = await prisma.venue.create({ data: venueData(input) });
  await logAudit(actorId, "VENUE_CREATED", `${venue.name} (${venue.type})`);
  return { ok: true, value: venue.venue_id };
}

export async function updateVenue(actorId: number, venueId: number, input: VenueInput): Promise<Result> {
  const current = await findVisibleVenue(venueId);
  if (!current) return fail({ form: "Venue not found." });
  const errors = validateVenueInput(input);
  if (Object.keys(errors).length) return fail(errors);
  const dbErrors = await checkAgainstDatabase(input, venueId);
  if (Object.keys(dbErrors).length) return fail(dbErrors);
  await prisma.venue.update({ where: { venue_id: venueId }, data: venueData(input) });
  await logAudit(actorId, "VENUE_UPDATED", input.name.trim());
  return { ok: true, value: undefined };
}

// ------------------------------------------------------------ remove (FR-2.1, UC-03 2a)
// Remove is always a soft delete. A venue that still has display nodes is only
// deactivated (and the Administrator is told why); otherwise it is marked DELETED
// and hidden. The row stays, so history that points to it keeps working.
export async function removeVenue(actorId: number, venueId: number): Promise<Result> {
  const v = await findVisibleVenue(venueId);
  if (!v) return fail({ form: "Venue not found." });
  const nodes = await prisma.displayNode.count({ where: { venue_id: venueId } });
  if (nodes > 0) {
    await prisma.venue.update({ where: { venue_id: venueId }, data: { status: "DEACTIVATED" } });
    await logAudit(actorId, "VENUE_DEACTIVATED", `${v.name} (has ${nodes} display node(s))`);
    return {
      ok: true, value: undefined,
      message: `“${v.name}” has ${nodes} display node(s), so it was deactivated instead of removed.`,
    };
  }
  await prisma.venue.update({ where: { venue_id: venueId }, data: { status: "DELETED" } });
  await logAudit(actorId, "VENUE_DELETED", v.name);
  return { ok: true, value: undefined, message: `“${v.name}” removed.` };
}

export async function setVenueActive(actorId: number, venueId: number, active: boolean): Promise<Result> {
  const v = await findVisibleVenue(venueId);
  if (!v) return fail({ form: "Venue not found." });
  await prisma.venue.update({ where: { venue_id: venueId }, data: { status: active ? "ACTIVE" : "DEACTIVATED" } });
  await logAudit(actorId, active ? "VENUE_ACTIVATED" : "VENUE_DEACTIVATED", v.name);
  return { ok: true, value: undefined, message: `“${v.name}” ${active ? "activated" : "deactivated"}.` };
}

// ------------------------------------------------------------ policy (FR-2.2)
export async function getPolicy(venueId: number) {
  const venue = await prisma.venue.findUnique({
    where: { venue_id: venueId },
    include: {
      company: true,
      policies: true,
      default_playlist: { orderBy: { position: "asc" }, include: { ad: true } },
    },
  });
  if (!venue || venue.status === "DELETED") return null;
  // ads that may go in this venue's default playlist: active ads of the same company
  const ads = await prisma.ad.findMany({
    where: { status: "ACTIVE", library: { company_id: venue.company_id } },
    orderBy: { title: "asc" },
  });
  return {
    venueId: venue.venue_id,
    name: venue.name,
    companyName: venue.company.name,
    banned: venue.policies.filter((p) => p.rule === "BAN").map((p) => p.category),
    playlist: venue.default_playlist.map((i) => i.ad_id),
    ads: ads.map((a) => ({ adId: a.ad_id, title: a.title, category: a.category, targetTag: a.target_tag })),
  };
}

/** Saves the banned categories. Every category not in the list is allowed. */
export async function savePolicy(actorId: number, venueId: number, banned: string[]): Promise<Result> {
  const v = await findVisibleVenue(venueId);
  if (!v) return fail({ form: "Venue not found." });
  const unique = [...new Set(banned)];
  const unknown = unique.filter((c) => !CATEGORY_VALUES.includes(c));
  if (unknown.length) return fail({ form: `Unknown category: ${unknown.join(", ")}` });

  // ads in the default playlist that are now banned must leave it (it has to obey the policy)
  const items = await prisma.defaultPlaylistItem.findMany({
    where: { venue_id: venueId }, orderBy: { position: "asc" }, include: { ad: true },
  });
  const keep = items.filter((i) => !unique.includes(i.ad.category));
  const dropped = items.filter((i) => unique.includes(i.ad.category)).map((i) => i.ad.title);

  await prisma.$transaction([
    prisma.venuePolicy.deleteMany({ where: { venue_id: venueId } }),
    prisma.venuePolicy.createMany({ data: unique.map((category) => ({ venue_id: venueId, category, rule: "BAN" as const })) }),
    ...(dropped.length
      ? [
          prisma.defaultPlaylistItem.deleteMany({ where: { venue_id: venueId } }),
          prisma.defaultPlaylistItem.createMany({ data: keep.map((i, n) => ({ venue_id: venueId, ad_id: i.ad_id, position: n + 1 })) }),
        ]
      : []),
  ]);
  await logAudit(actorId, "VENUE_POLICY_UPDATED", `${v.name}: banned ${unique.length ? unique.join(", ") : "none"}`);
  return {
    ok: true, value: undefined,
    message: dropped.length ? `Removed from the default playlist because now banned: ${dropped.join(", ")}.` : undefined,
  };
}

// ------------------------------------------------------------ default playlist (FR-2.7)
/** Replaces the default playlist with these ads, in this order. */
export async function saveDefaultPlaylist(actorId: number, venueId: number, adIds: number[]): Promise<Result> {
  const v = await findVisibleVenue(venueId);
  if (!v) return fail({ form: "Venue not found." });
  const ids = adIds.filter((id, i) => adIds.indexOf(id) === i); // no repeats
  if (ids.length > MAX_DEFAULT_PLAYLIST) return fail({ form: `At most ${MAX_DEFAULT_PLAYLIST} ads.` });

  const ads = await prisma.ad.findMany({ where: { ad_id: { in: ids } }, include: { library: true } });
  const banned = new Set((await prisma.venuePolicy.findMany({ where: { venue_id: venueId, rule: "BAN" } })).map((p) => p.category));
  for (const id of ids) {
    const ad = ads.find((a) => a.ad_id === id);
    if (!ad || ad.status !== "ACTIVE" || ad.library.company_id !== v.company_id)
      return fail({ form: `Ad ${id} is not an active ad of this venue's company.` });
    // the default playlist plays when nothing passes the engine, so it must obey the policy
    if (banned.has(ad.category)) return fail({ form: `“${ad.title}” is in a banned category (${ad.category}).` });
  }

  await prisma.$transaction([
    prisma.defaultPlaylistItem.deleteMany({ where: { venue_id: venueId } }),
    prisma.defaultPlaylistItem.createMany({ data: ids.map((ad_id, i) => ({ venue_id: venueId, ad_id, position: i + 1 })) }),
  ]);
  await logAudit(actorId, "DEFAULT_PLAYLIST_UPDATED", `${v.name}: ${ids.length} ad(s)`);
  return { ok: true, value: undefined };
}
