// GET /api/edge-export?venueId=1&nodeId=N-01 → a zip with ads.json, policy.json and
// the ad videos for one venue (docs/contracts.md sections 3 and 4). At 30 % this zip is
// how ads reach the edge laptop; the sync API replaces it at 60 %.
import type { NextRequest } from "next/server";
import { zipSync, type Zippable } from "fflate";
import { getCurrentUser } from "@/lib/dal";
import { buildEdgeExport } from "@/lib/ads";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return new Response("Not logged in", { status: 401 });
  if (user.role !== "CM" && user.role !== "ADMIN") return new Response("Not allowed", { status: 403 });

  const venueId = Number(req.nextUrl.searchParams.get("venueId"));
  const nodeId = req.nextUrl.searchParams.get("nodeId") || undefined;
  if (!Number.isInteger(venueId)) return new Response("venueId is required", { status: 400 });

  const r = await buildEdgeExport(user, venueId, nodeId);
  if (!r.ok) return new Response(r.errors.form ?? "Export failed", { status: 400 });

  // videos are already compressed, so they are stored as they are (level 0); JSON is deflated
  const entries: Zippable = {};
  for (const [name, bytes] of Object.entries(r.value.files)) {
    entries[name] = [bytes, { level: name.endsWith(".mp4") ? 0 : 6 }];
  }
  const zip = zipSync(entries);
  const fileName = `edge-export-venue${venueId}${nodeId ? `-${nodeId}` : ""}.zip`.replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Content-Length": String(zip.length),
      "Cache-Control": "no-store",
    },
  });
}
