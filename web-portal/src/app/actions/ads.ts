"use server";

// M8 Server Actions for editing and deleting ads (UC-05). The upload itself is the
// POST /api/ads route, because videos are too big for a Server Action.
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/dal";
import { deleteAd, updateAd, type AdErrors, type AdInput } from "@/lib/ads";

function back(path: string, params: Record<string, string>): never {
  redirect(`${path}?${new URLSearchParams(params).toString()}`);
}

export type AdFormState = { errors?: AdErrors; values?: AdInput };

export async function updateAdAction(_prev: AdFormState, formData: FormData): Promise<AdFormState> {
  const cm = await requireRole("CM");
  const s = (k: string) => String(formData.get(k) ?? "");
  const input: AdInput = { title: s("title"), category: s("category"), targetTag: s("targetTag"), importance: s("importance") };
  const adId = Number(s("adId"));
  const r = await updateAd({ userId: cm.userId, companyId: cm.companyId }, adId, input);
  if (!r.ok) return { errors: r.errors, values: input };
  back("/ads", { done: `“${input.title.trim()}” saved.` });
}

export async function deleteAdAction(adId: number) {
  const cm = await requireRole("CM");
  const r = await deleteAd({ userId: cm.userId, companyId: cm.companyId }, adId);
  back("/ads", r.ok ? { done: `“${r.value}” deleted.` } : { error: r.errors.form ?? "Could not delete." });
}
