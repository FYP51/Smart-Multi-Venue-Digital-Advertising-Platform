// POST /api/ads: upload one ad video with its tags (UC-05, FR-3.1, SEC-8).
// A Route Handler (not a Server Action) because Server Actions accept only small
// bodies, and videos are up to MAX_UPLOAD_MB. /api is outside proxy.ts, so the
// session and role are checked here.
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/dal";
import { createAd } from "@/lib/ads";
import { maxUploadBytes } from "@/lib/ad-files";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ errors: { form: "Your session has ended. Log in again." } }, { status: 401 });
  if (user.role !== "CM") return NextResponse.json({ errors: { form: "Only Campaign Managers can upload ads." } }, { status: 403 });

  // the request must come from this site's own pages (the cookie is SameSite=Lax too)
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host"))
    return NextResponse.json({ errors: { form: "Bad request origin." } }, { status: 403 });

  // refuse big bodies before reading them, when the browser says the size
  const length = Number(req.headers.get("content-length") || 0);
  if (length > maxUploadBytes() + 1024 * 1024)
    return NextResponse.json({ errors: { file: `The file is larger than ${Math.round(maxUploadBytes() / 1048576)} MB.` } }, { status: 413 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ errors: { form: "Could not read the upload. Try again." } }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ errors: { file: "Choose a video file." } }, { status: 400 });

  const s = (k: string) => String(form.get(k) ?? "");
  const r = await createAd(
    { userId: user.userId, companyId: user.companyId },
    { title: s("title"), category: s("category"), targetTag: s("targetTag"), importance: s("importance") },
    { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) },
    Number(s("browserDuration")) || undefined,
  );
  if (!r.ok) return NextResponse.json({ errors: r.errors }, { status: 400 });
  return NextResponse.json({ adId: r.value }, { status: 201 });
}
