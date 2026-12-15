// M8 upload checks (SEC-8) and reading the length of an MP4. No database here,
// so the same functions run in the API route and in the tests.

export const MAX_DURATION_SEC = 600; // 10 minutes is plenty for a screen ad

export function maxUploadBytes(): number {
  const mb = Number(process.env.MAX_UPLOAD_MB || 50);
  return (Number.isFinite(mb) && mb > 0 ? mb : 50) * 1024 * 1024;
}

/**
 * SEC-8: only MP4 videos, checked three ways (name, declared type, and the bytes
 * themselves: every MP4 has "ftyp" at byte 4), and not bigger than MAX_UPLOAD_MB.
 * Returns an error message, or null when the file is fine.
 */
export function checkVideoFile(name: string, type: string, bytes: Uint8Array): string | null {
  if (!name.toLowerCase().endsWith(".mp4")) return "Only .mp4 files can be uploaded.";
  if (type && type !== "video/mp4") return `The file type is ${type}; only video/mp4 is accepted.`;
  if (bytes.length === 0) return "The file is empty.";
  if (bytes.length > maxUploadBytes()) return `The file is larger than ${Math.round(maxUploadBytes() / 1048576)} MB.`;
  if (bytes.length < 12 || ascii(bytes, 4, 8) !== "ftyp") return "This is not a real MP4 video (the file contents do not match).";
  return null;
}

/** Whole seconds of an MP4 (from its "mvhd" box), rounded up, or null if it cannot be read. */
export function mp4DurationSec(bytes: Uint8Array): number | null {
  const moov = findBox(bytes, 0, bytes.length, "moov");
  if (!moov) return null;
  const mvhd = findBox(bytes, moov.start, moov.end, "mvhd");
  if (!mvhd) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const p = mvhd.start; // first byte after the box header
  if (p + 4 > bytes.length) return null;
  const version = bytes[p];
  let timescale: number, duration: number;
  if (version === 1) {
    if (p + 32 > bytes.length) return null;
    timescale = dv.getUint32(p + 20);
    duration = Number(dv.getBigUint64(p + 24));
  } else {
    if (p + 20 > bytes.length) return null;
    timescale = dv.getUint32(p + 12);
    duration = dv.getUint32(p + 16);
  }
  if (!timescale || !duration) return null;
  return Math.max(1, Math.ceil(duration / timescale));
}

function ascii(b: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...b.subarray(from, to));
}

/** Finds a box by type between start and end; returns where its contents begin and end. */
function findBox(b: Uint8Array, start: number, end: number, type: string): { start: number; end: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = start;
  while (p + 8 <= end) {
    let size = dv.getUint32(p);
    let header = 8;
    if (size === 1) {
      if (p + 16 > end) return null;
      size = Number(dv.getBigUint64(p + 8));
      header = 16;
    } else if (size === 0) {
      size = end - p; // box runs to the end
    }
    if (size < header) return null;
    if (ascii(b, p + 4, p + 8) === type) return { start: p + header, end: Math.min(p + size, end) };
    p += size;
  }
  return null;
}
