// Where ad videos are kept (M8). Server code only (imported by lib/ads.ts and the API routes). Two drivers, chosen by STORAGE_DRIVER in .env:
//   local    (default) files go in web-portal/storage/ on this computer (gitignored).
//            Good for development and the demo laptop.
//   supabase files go in the private Supabase Storage bucket SUPABASE_BUCKET (default "ads"),
//            through the Storage REST API with the server-only secret key. Nothing here
//            runs in the browser, so the key never leaves the server (SEC-5).
// ad.file_path stores the key, e.g. "uploads/1/2f9c...e1.mp4". Keys not starting with
// "uploads/" (the seed's "ads_cache/toyland.mp4") are files that only exist on the edge laptop.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const UPLOAD_PREFIX = "uploads/";
// (turbopackIgnore: the folder is chosen at run time, so the build must not try to trace it)
// STORAGE_LOCAL_DIR is only for the tests; normally files go in web-portal/storage/
const localRoot = () => path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_LOCAL_DIR || path.join(process.cwd(), "storage"));

function driver(): "local" | "supabase" {
  return process.env.STORAGE_DRIVER === "supabase" ? "supabase" : "local";
}

function localPath(key: string): string {
  const root = localRoot();
  const full = path.resolve(root, key);
  // never let a key point outside the storage folder
  if (!full.startsWith(root + path.sep)) throw new Error("Bad storage key");
  return full;
}

function supabase() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("STORAGE_DRIVER=supabase needs SUPABASE_URL and SUPABASE_SECRET_KEY in .env");
  const bucket = process.env.SUPABASE_BUCKET || "ads";
  // New "sb_secret_..." keys go in the apikey header only; old JWT service_role keys also as Bearer.
  const headers: Record<string, string> = { apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  const object = (k: string) => `${url}/storage/v1/object/${bucket}/${k.split("/").map(encodeURIComponent).join("/")}`;
  return { headers, object };
}

export async function saveFile(key: string, data: Uint8Array, contentType = "video/mp4"): Promise<void> {
  if (driver() === "local") {
    const full = localPath(key);
    await mkdir(/*turbopackIgnore: true*/ path.dirname(full), { recursive: true });
    await writeFile(/*turbopackIgnore: true*/ full, data);
    return;
  }
  const s = supabase();
  const res = await fetch(s.object(key), {
    method: "POST",
    headers: { ...s.headers, "Content-Type": contentType, "x-upsert": "false" },
    body: Buffer.from(data),
  });
  if (!res.ok) throw new Error(`Supabase Storage upload failed (${res.status}): ${await res.text()}`);
}

/** The file's bytes, or null if it is not in storage. */
export async function readStoredFile(key: string): Promise<Uint8Array | null> {
  if (!key.startsWith(UPLOAD_PREFIX)) return null;
  if (driver() === "local") {
    try {
      return new Uint8Array(await readFile(/*turbopackIgnore: true*/ localPath(key)));
    } catch {
      return null;
    }
  }
  const s = supabase();
  const res = await fetch(s.object(key), { headers: s.headers });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Supabase Storage download failed (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function deleteStoredFile(key: string): Promise<void> {
  if (!key.startsWith(UPLOAD_PREFIX)) return;
  if (driver() === "local") {
    await rm(/*turbopackIgnore: true*/ localPath(key), { force: true });
    return;
  }
  const s = supabase();
  await fetch(s.object(key), { method: "DELETE", headers: s.headers });
}
