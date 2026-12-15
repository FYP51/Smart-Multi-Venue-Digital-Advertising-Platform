// GET /api/ads/{id}/video: plays an uploaded ad in the portal's preview.
// Only the ad's own company (or an Admin) may see it; the bucket itself is private.
import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/dal";
import { readAdVideo } from "@/lib/ads";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/ads/[id]/video">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Not logged in", { status: 401 });
  const { id } = await ctx.params;
  const bytes = Number.isInteger(Number(id)) ? await readAdVideo(user, Number(id)) : null;
  if (!bytes) return new Response("Not found", { status: 404 });

  const size = bytes.length;
  const headers = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Cache-Control": "private, no-store" };
  // browsers ask for byte ranges to seek inside a video
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new Response(new Uint8Array(bytes.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Length": String(size) } });
}
