"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AdErrors, AdInput } from "@/lib/ads";
import { AdFields, Field } from "../ad-fields";

/** The browser's own reading of the video length; the server reads the MP4 itself first. */
function readDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    const done = (d?: number) => { URL.revokeObjectURL(url); resolve(d); };
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? video.duration : undefined);
    video.onerror = () => done(undefined);
    setTimeout(() => done(undefined), 5000);
    video.src = url;
  });
}

export function UploadForm({ maxMb }: { maxMb: number }) {
  const router = useRouter();
  const [errors, setErrors] = useState<AdErrors>({});
  const [values, setValues] = useState<AdInput>({ title: "", category: "", targetTag: "", importance: "5" });
  const [busy, setBusy] = useState(false);

  async function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = new FormData(ev.currentTarget);
    setValues({
      title: String(form.get("title") ?? ""), category: String(form.get("category") ?? ""),
      targetTag: String(form.get("targetTag") ?? ""), importance: String(form.get("importance") ?? ""),
    });
    const file = form.get("file");
    // quick checks here save a long upload; the server checks everything again (SEC-8)
    if (!(file instanceof File) || !file.size) return setErrors({ file: "Choose a video file." });
    if (!file.name.toLowerCase().endsWith(".mp4")) return setErrors({ file: "Only .mp4 files can be uploaded." });
    if (file.size > maxMb * 1048576) return setErrors({ file: `The file is larger than ${maxMb} MB.` });

    setBusy(true);
    setErrors({});
    const d = await readDuration(file);
    if (d) form.set("browserDuration", String(d));
    try {
      const res = await fetch("/api/ads", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) return router.push("/login?reason=expired");
      if (!res.ok) return setErrors(body.errors ?? { form: "Upload failed." });
      router.push(`/ads?done=${encodeURIComponent(`Ad ${body.adId} uploaded.`)}`);
      router.refresh();
    } catch {
      setErrors({ form: "Upload failed. Check the connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form key={JSON.stringify(values)} onSubmit={submit} className="flex max-w-lg flex-col gap-4" noValidate>
      {errors.form && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{errors.form}</p>}
      <Field label="Video (.mp4)" error={errors.file} hint={`MP4 only, up to ${maxMb} MB. Length is read from the file.`}>
        <input name="file" type="file" accept="video/mp4,.mp4" className="text-sm font-normal" />
      </Field>
      <AdFields v={values} e={errors} />
      <div className="flex gap-3">
        <button type="submit" disabled={busy} className="rounded-md bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-60">
          {busy ? "Uploading…" : "Upload"}
        </button>
        <Link href="/ads" className="rounded-md px-4 py-2 text-gray-700 hover:bg-gray-100">Cancel</Link>
      </div>
    </form>
  );
}
