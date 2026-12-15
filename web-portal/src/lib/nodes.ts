// UC-04 Manage Display Nodes (FR-2.3) and UC-04a camera viewing zone (FR-2.4, FR-4.8).
// Server Actions in src/app/actions/nodes.ts check the ADMIN role, then call these.
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";

export type NodeInput = {
  nodeId: string;
  name: string;
  venueId: string;
  zoneX: string; // fractions of the frame, 0-1 (docs/contracts.md section 4)
  zoneY: string;
  zoneW: string;
  zoneH: string;
  closeness: string; // FR-4.4, default 1.5
  maxFamilySize: string; // FR-4.5, default 6
};
export type NodeErrors = Partial<Record<keyof NodeInput | "zone" | "form", string>>;
export type Result<T = undefined> = { ok: true; value: T } | { ok: false; errors: NodeErrors };

export const DEFAULT_ZONE = { zoneX: "0.1", zoneY: "0", zoneW: "0.8", zoneH: "1", closeness: "1.5", maxFamilySize: "6" };
const NODE_ID_RE = /^[A-Z0-9][A-Z0-9_-]{1,19}$/;
const fail = (errors: NodeErrors): { ok: false; errors: NodeErrors } => ({ ok: false, errors });

/** A new random credential for an edge node: shown once, stored only as a bcrypt hash (SEC-4). */
export function newApiKey(): string {
  return randomBytes(24).toString("base64url"); // 32 characters
}

// ------------------------------------------------------------ validation
export function validateNodeInput(input: NodeInput, mode: "create" | "edit"): NodeErrors {
  const e: NodeErrors = {};
  if (mode === "create") {
    const id = input.nodeId.trim().toUpperCase();
    if (!id) e.nodeId = "Node ID is required, e.g. N-03.";
    else if (!NODE_ID_RE.test(id)) e.nodeId = "2 to 20 characters: letters, numbers, dash or underscore.";
  }
  if (!input.name.trim()) e.name = "Name is required, e.g. Food court main screen.";
  else if (input.name.trim().length > 120) e.name = "At most 120 characters.";
  if (!input.venueId) e.venueId = "Choose the venue of this screen.";

  const n = (s: string) => (s.trim() === "" ? NaN : Number(s));
  const [x, y, w, h] = [n(input.zoneX), n(input.zoneY), n(input.zoneW), n(input.zoneH)];
  if (![x, y, w, h].every(Number.isFinite)) e.zone = "Zone values must be numbers between 0 and 1.";
  else if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001)
    e.zone = "The zone must fit inside the frame: x, y ≥ 0, width and height > 0, x + width ≤ 1, y + height ≤ 1.";

  const c = n(input.closeness);
  if (!Number.isFinite(c) || c < 0.5 || c > 5) e.closeness = "Between 0.5 and 5 (default 1.5).";
  const m = n(input.maxFamilySize);
  if (!Number.isInteger(m) || m < 2 || m > 10) e.maxFamilySize = "A whole number from 2 to 10 (default 6).";
  return e;
}

function zoneData(input: NodeInput) {
  return {
    zone_area: { x: Number(input.zoneX), y: Number(input.zoneY), w: Number(input.zoneW), h: Number(input.zoneH) },
    closeness_threshold: Number(input.closeness),
    max_family_size: Number(input.maxFamilySize),
  };
}

async function activeVenue(venueId: string) {
  const v = await prisma.venue.findUnique({ where: { venue_id: Number(venueId) } });
  return v && v.status === "ACTIVE" ? v : null;
}

// ------------------------------------------------------------ read
export async function listNodes() {
  const nodes = await prisma.displayNode.findMany({
    include: { venue: { include: { company: true } }, camera_zone: true },
    orderBy: { node_id: "asc" },
  });
  return nodes.map((n) => {
    const z = (n.camera_zone?.zone_area ?? null) as { x: number; y: number; w: number; h: number } | null;
    return {
      nodeId: n.node_id,
      name: n.name,
      venueName: n.venue.name,
      companyName: n.venue.company.name,
      status: n.status,
      lastSync: n.last_sync_time,
      zone: z ? `x ${z.x}, y ${z.y}, w ${z.w}, h ${z.h}` : "—",
      closeness: n.camera_zone ? Number(n.camera_zone.closeness_threshold) : null,
      maxFamilySize: n.camera_zone?.max_family_size ?? null,
    };
  });
}

export async function getNodeForEdit(nodeId: string): Promise<NodeInput | null> {
  const n = await prisma.displayNode.findUnique({ where: { node_id: nodeId }, include: { camera_zone: true } });
  if (!n) return null;
  const z = (n.camera_zone?.zone_area ?? null) as { x: number; y: number; w: number; h: number } | null;
  return {
    nodeId: n.node_id,
    name: n.name,
    venueId: String(n.venue_id),
    zoneX: z ? String(z.x) : DEFAULT_ZONE.zoneX,
    zoneY: z ? String(z.y) : DEFAULT_ZONE.zoneY,
    zoneW: z ? String(z.w) : DEFAULT_ZONE.zoneW,
    zoneH: z ? String(z.h) : DEFAULT_ZONE.zoneH,
    closeness: n.camera_zone ? String(Number(n.camera_zone.closeness_threshold)) : DEFAULT_ZONE.closeness,
    maxFamilySize: n.camera_zone ? String(n.camera_zone.max_family_size) : DEFAULT_ZONE.maxFamilySize,
  };
}

export async function listActiveVenues() {
  const venues = await prisma.venue.findMany({
    where: { status: "ACTIVE" },
    include: { company: true },
    orderBy: [{ company_id: "asc" }, { name: "asc" }],
  });
  return venues.map((v) => ({ venueId: v.venue_id, label: `${v.name} (${v.company.name})` }));
}

// ------------------------------------------------------------ create / edit
export async function createNode(actorId: number, input: NodeInput): Promise<Result<{ nodeId: string; apiKey: string }>> {
  const errors = validateNodeInput(input, "create");
  if (Object.keys(errors).length) return fail(errors);
  const nodeId = input.nodeId.trim().toUpperCase();
  if (await prisma.displayNode.findUnique({ where: { node_id: nodeId } }))
    return fail({ nodeId: `Node ${nodeId} is already registered.` }); // UC-04 3a
  if (!(await activeVenue(input.venueId))) return fail({ venueId: "Choose an active venue." });

  const apiKey = newApiKey();
  await prisma.displayNode.create({
    data: {
      node_id: nodeId,
      name: input.name.trim(),
      venue_id: Number(input.venueId),
      api_key_hash: await bcrypt.hash(apiKey, 10),
      camera_zone: { create: zoneData(input) },
    },
  });
  await logAudit(actorId, "NODE_CREATED", `${nodeId} (${input.name.trim()})`);
  return { ok: true, value: { nodeId, apiKey } };
}

export async function updateNode(actorId: number, nodeId: string, input: NodeInput): Promise<Result> {
  const current = await prisma.displayNode.findUnique({ where: { node_id: nodeId } });
  if (!current) return fail({ form: "Node not found." });
  const errors = validateNodeInput(input, "edit");
  if (Object.keys(errors).length) return fail(errors);
  if (!(await activeVenue(input.venueId))) return fail({ venueId: "Choose an active venue." });

  await prisma.displayNode.update({
    where: { node_id: nodeId },
    data: {
      name: input.name.trim(),
      venue_id: Number(input.venueId),
      camera_zone: { upsert: { create: zoneData(input), update: zoneData(input) } },
    },
  });
  await logAudit(actorId, "NODE_UPDATED", nodeId);
  return { ok: true, value: undefined };
}

/** A new key replaces the old one (e.g. the laptop was lost). The old key stops working. */
export async function regenerateNodeKey(actorId: number, nodeId: string): Promise<Result<string>> {
  const current = await prisma.displayNode.findUnique({ where: { node_id: nodeId } });
  if (!current) return fail({ form: "Node not found." });
  const apiKey = newApiKey();
  await prisma.displayNode.update({ where: { node_id: nodeId }, data: { api_key_hash: await bcrypt.hash(apiKey, 10) } });
  await logAudit(actorId, "NODE_KEY_REGENERATED", nodeId);
  return { ok: true, value: apiKey };
}

/** At 30 % no cloud logs point to a node yet, so removing it deletes it (its zone goes too). */
export async function removeNode(actorId: number, nodeId: string): Promise<Result> {
  const current = await prisma.displayNode.findUnique({ where: { node_id: nodeId } });
  if (!current) return fail({ form: "Node not found." });
  await prisma.displayNode.delete({ where: { node_id: nodeId } });
  await logAudit(actorId, "NODE_REMOVED", nodeId);
  return { ok: true, value: undefined };
}

/** For the sync API later (60 %): is this the right key for this node? */
export async function checkNodeKey(nodeId: string, apiKey: string): Promise<boolean> {
  const n = await prisma.displayNode.findUnique({ where: { node_id: nodeId } });
  return !!n && (await bcrypt.compare(apiKey, n.api_key_hash));
}
