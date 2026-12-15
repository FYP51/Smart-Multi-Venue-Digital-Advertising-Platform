// UC-05 Manage Ad Library (FR-3.1, FR-3.2) and the "Export for edge" files
// (docs/contracts.md sections 3 and 4). A Campaign Manager works only with the
// ads of their own company (FR-1.5). Tested in src/lib/m78.test.ts.
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { CATEGORY_VALUES, TARGET_TAGS } from "@/lib/categories";
import { checkVideoFile, MAX_DURATION_SEC, mp4DurationSec } from "@/lib/ad-files";
import { deleteStoredFile, readStoredFile, saveFile, UPLOAD_PREFIX } from "@/lib/storage";
import type { TargetTag } from "@/generated/prisma/enums";

export type AdInput = { title: string; category: string; targetTag: string; importance: string };
export type AdErrors = Partial<Record<keyof AdInput | "file" | "form", string>>;
export type Result<T = undefined> = { ok: true; value: T } | { ok: false; errors: AdErrors };
export type Actor = { userId: number; companyId: number | null };

const fail = (errors: AdErrors): { ok: false; errors: AdErrors } => ({ ok: false, errors });

export function validateAdInput(input: AdInput): AdErrors {
  const e: AdErrors = {};
  const title = input.title.trim();
  if (!title) e.title = "Title is required.";
  else if (title.length > 120) e.title = "At most 120 characters.";
  if (!CATEGORY_VALUES.includes(input.category)) e.category = "Choose a category.";
  if (!(TARGET_TAGS as readonly string[]).includes(input.targetTag)) e.targetTag = "Choose one target audience.";
  const w = Number(input.importance);
  if (!Number.isInteger(w) || w < 1 || w > 10) e.importance = "A whole number from 1 (low) to 10 (high).";
  return e;
}

/** The company's ad library: the one this CM manages, else the company's first, else a new one. */
async function libraryFor(actor: Actor) {
  if (!actor.companyId) return null;
  return (
    (await prisma.adLibrary.findFirst({ where: { company_id: actor.companyId, manager_id: actor.userId } })) ??
    (await prisma.adLibrary.findFirst({ where: { company_id: actor.companyId }, orderBy: { library_id: "asc" } })) ??
    (await prisma.adLibrary.create({ data: { company_id: actor.companyId, manager_id: actor.userId, name: "Ad Library" } }))
  );
}

async function findCompanyAd(actor: Actor, adId: number) {
  if (!actor.companyId || !Number.isInteger(adId)) return null;
  const ad = await prisma.ad.findUnique({ where: { ad_id: adId }, include: { library: true } });
  if (!ad || ad.status === "DELETED" || ad.library.company_id !== actor.companyId) return null;
  return ad;
}

// ------------------------------------------------------------ read
export async function listAds(actor: Actor) {
  if (!actor.companyId) return [];
  const ads = await prisma.ad.findMany({
    where: { status: { not: "DELETED" }, library: { company_id: actor.companyId } },
    orderBy: { ad_id: "desc" },
  });
  return ads.map((a) => ({
    adId: a.ad_id,
    title: a.title,
    category: a.category,
    targetTag: a.target_tag,
    importance: a.importance_weight,
    durationSec: a.duration_sec,
    hasFile: a.file_path.startsWith(UPLOAD_PREFIX),
    fileName: a.file_path.split("/").pop() ?? "",
  }));
}

export async function getAdForEdit(actor: Actor, adId: number) {
  const ad = await findCompanyAd(actor, adId);
  if (!ad) return null;
  return {
    adId: ad.ad_id,
    durationSec: ad.duration_sec,
    hasFile: ad.file_path.startsWith(UPLOAD_PREFIX),
    input: { title: ad.title, category: ad.category, targetTag: ad.target_tag, importance: String(ad.importance_weight) } as AdInput,
  };
}

/** For the video route: the stored file of an ad this user may see, or null. */
export async function readAdVideo(actor: Actor & { role: string }, adId: number): Promise<Uint8Array | null> {
  const ad = await prisma.ad.findUnique({ where: { ad_id: adId }, include: { library: true } });
  if (!ad || ad.status === "DELETED") return null;
  if (actor.role !== "ADMIN" && ad.library.company_id !== actor.companyId) return null;
  return readStoredFile(ad.file_path);
}

// ------------------------------------------------------------ upload / edit / delete
/**
 * UC-05: checks the file (SEC-8) and the tags, stores the video, then adds the ad.
 * The length is read from the MP4 itself; the browser's value is only a fallback.
 */
export async function createAd(
  actor: Actor,
  input: AdInput,
  file: { name: string; type: string; bytes: Uint8Array },
  browserDurationSec?: number,
): Promise<Result<number>> {
  const errors = validateAdInput(input);
  const fileError = checkVideoFile(file.name, file.type, file.bytes);
  if (fileError) errors.file = fileError;
  if (Object.keys(errors).length) return fail(errors);

  let duration = mp4DurationSec(file.bytes);
  if (duration === null && browserDurationSec && Number.isFinite(browserDurationSec)) duration = Math.ceil(browserDurationSec);
  if (!duration) return fail({ file: "Could not read the video length. Re-export the video as a normal MP4 (H.264)." });
  if (duration > MAX_DURATION_SEC) return fail({ file: `The video is ${duration} s long; the limit is ${MAX_DURATION_SEC} s.` });

  const library = await libraryFor(actor);
  if (!library) return fail({ form: "Your account is not linked to a company." });

  const key = `${UPLOAD_PREFIX}${library.company_id}/${randomUUID()}.mp4`;
  await saveFile(key, file.bytes);
  try {
    const ad = await prisma.ad.create({
      data: {
        library_id: library.library_id,
        title: input.title.trim(),
        file_path: key,
        duration_sec: duration,
        category: input.category,
        target_tag: input.targetTag as TargetTag,
        importance_weight: Number(input.importance),
      },
    });
    await logAudit(actor.userId, "AD_UPLOADED", `${ad.ad_id}: ${ad.title} (${ad.target_tag}, ${ad.category}, ${duration}s)`);
    return { ok: true, value: ad.ad_id };
  } catch (err) {
    await deleteStoredFile(key); // no orphan files if the database insert failed
    throw err;
  }
}

/** FR-3.2: change the title and tags. The video itself is not replaced (upload a new ad). */
export async function updateAd(actor: Actor, adId: number, input: AdInput): Promise<Result> {
  const ad = await findCompanyAd(actor, adId);
  if (!ad) return fail({ form: "Ad not found." });
  const errors = validateAdInput(input);
  if (Object.keys(errors).length) return fail(errors);

  // a new category may now be banned at a venue whose default playlist has this ad
  const clashes = await prisma.defaultPlaylistItem.findMany({
    where: { ad_id: adId, venue: { policies: { some: { category: input.category, rule: "BAN" } } } },
    include: { venue: true },
  });
  if (clashes.length)
    return fail({
      category: `“${input.category}” is banned at ${clashes.map((c) => c.venue.name).join(", ")}, where this ad is in the default playlist. Ask the Administrator to remove it there first.`,
    });

  await prisma.ad.update({
    where: { ad_id: adId },
    data: {
      title: input.title.trim(),
      category: input.category,
      target_tag: input.targetTag as TargetTag,
      importance_weight: Number(input.importance),
    },
  });
  await logAudit(actor.userId, "AD_UPDATED", `${adId}: ${input.title.trim()}`);
  return { ok: true, value: undefined };
}

/**
 * Soft delete (status DELETED): reports later still need the ad's row. It also leaves
 * every default playlist, and the remaining ads move up so positions stay 1, 2, 3 ...
 */
export async function deleteAd(actor: Actor, adId: number): Promise<Result<string>> {
  const ad = await findCompanyAd(actor, adId);
  if (!ad) return fail({ form: "Ad not found." });
  const venues = await prisma.defaultPlaylistItem.findMany({ where: { ad_id: adId }, select: { venue_id: true }, distinct: ["venue_id"] });

  await prisma.$transaction(async (tx) => {
    await tx.ad.update({ where: { ad_id: adId }, data: { status: "DELETED" } });
    for (const { venue_id } of venues) {
      const rest = await tx.defaultPlaylistItem.findMany({ where: { venue_id, ad_id: { not: adId } }, orderBy: { position: "asc" } });
      await tx.defaultPlaylistItem.deleteMany({ where: { venue_id } });
      await tx.defaultPlaylistItem.createMany({ data: rest.map((r, i) => ({ venue_id, ad_id: r.ad_id, position: i + 1 })) });
    }
  });
  await logAudit(actor.userId, "AD_DELETED", `${adId}: ${ad.title}`);
  return { ok: true, value: ad.title };
}

// ------------------------------------------------------------ export for edge
/** Venues (and their nodes) this user may export for: the CM's company, or all for an Admin. */
export async function exportChoices(actor: Actor & { role: string }) {
  const venues = await prisma.venue.findMany({
    where: { status: "ACTIVE", ...(actor.role === "ADMIN" ? {} : { company_id: actor.companyId ?? -1 }) },
    include: { display_nodes: { orderBy: { node_id: "asc" } } },
    orderBy: { name: "asc" },
  });
  return venues.map((v) => ({
    venueId: v.venue_id,
    name: v.name,
    nodes: v.display_nodes.map((n) => ({ nodeId: n.node_id, name: n.name })),
  }));
}

export type EdgeExport = {
  files: Record<string, Uint8Array>; // path inside the zip -> bytes
  adCount: number;
  missing: string[]; // ads whose video is not in storage (they must already be on the laptop)
};

const DEFAULT_CAMERA_ZONE = { zone_area: { x: 0.1, y: 0, w: 0.8, h: 1 }, closeness_threshold: 1.5, max_family_size: 6 };

/**
 * Builds ads.json + policy.json (+ the videos) for one venue, exactly in the formats of
 * docs/contracts.md, so M3/M4 read them with no changes. The node gives the camera zone.
 */
export async function buildEdgeExport(
  actor: Actor & { role: string },
  venueId: number,
  nodeId?: string,
): Promise<Result<EdgeExport>> {
  const venue = await prisma.venue.findUnique({
    where: { venue_id: venueId },
    include: {
      policies: true,
      default_playlist: { orderBy: { position: "asc" } },
      display_nodes: { include: { camera_zone: true } },
    },
  });
  if (!venue || venue.status !== "ACTIVE") return fail({ form: "Choose an active venue." });
  if (actor.role !== "ADMIN" && venue.company_id !== actor.companyId) return fail({ form: "Choose an active venue." });
  const node = nodeId ? venue.display_nodes.find((n) => n.node_id === nodeId) : undefined;
  if (nodeId && !node) return fail({ form: `Node ${nodeId} is not at this venue.` });

  const ads = await prisma.ad.findMany({
    where: { status: "ACTIVE", library: { company_id: venue.company_id } },
    orderBy: { ad_id: "asc" },
  });

  const files: Record<string, Uint8Array> = {};
  const missing: string[] = [];
  const adsJson = [];
  for (const a of ads) {
    let file = a.file_path; // seed ads: "ads_cache/toyland.mp4", already on the laptop
    const bytes = await readStoredFile(a.file_path);
    if (bytes) {
      file = `ads_cache/ad_${a.ad_id}.mp4`;
      files[file] = bytes;
    } else {
      missing.push(`${a.title} → ${file}`);
    }
    adsJson.push({
      ad_id: a.ad_id,
      title: a.title,
      file,
      duration_sec: a.duration_sec,
      category: a.category,
      target_tag: a.target_tag,
      importance_weight: a.importance_weight,
    });
  }

  const zone = node?.camera_zone;
  const policyJson = {
    venue_id: venue.venue_id,
    banned_categories: venue.policies.filter((p) => p.rule === "BAN").map((p) => p.category).sort(),
    // only ads that are being exported (a deleted ad cannot be played)
    default_playlist: venue.default_playlist.map((i) => i.ad_id).filter((id) => ads.some((a) => a.ad_id === id)),
    camera_zone: zone
      ? { zone_area: zone.zone_area, closeness_threshold: Number(zone.closeness_threshold), max_family_size: zone.max_family_size }
      : DEFAULT_CAMERA_ZONE,
  };

  const enc = new TextEncoder();
  files["ads.json"] = enc.encode(JSON.stringify(adsJson, null, 2) + "\n");
  files["policy.json"] = enc.encode(JSON.stringify(policyJson, null, 2) + "\n");
  files["EXPORT_README.txt"] = enc.encode(
    [
      `Smart Ads export for venue "${venue.name}"${node ? `, node ${node.node_id}` : " (no node chosen: default camera zone)"}`,
      `Made ${new Date().toISOString()}`,
      "",
      "1. Unzip this into the edge-client folder (ads.json and policy.json next to main.py,",
      "   the videos into ads_cache/). Existing files with the same names are replaced.",
      '2. In config.json set:  "ads_file": "ads.json",  "policy_file": "policy.json"',
      "3. Run:  python main.py --dry-run --no-camera   then   python main.py",
      "",
      missing.length ? "These videos are not in the portal, so they must already be in ads_cache/:" : "All videos are included.",
      ...missing.map((m) => `  - ${m}`),
      "",
    ].join("\n"),
  );

  await logAudit(actor.userId, "EDGE_EXPORT", `${venue.name}${node ? ` / ${node.node_id}` : ""}: ${ads.length} ad(s)`);
  return { ok: true, value: { files, adCount: ads.length, missing } };
}
