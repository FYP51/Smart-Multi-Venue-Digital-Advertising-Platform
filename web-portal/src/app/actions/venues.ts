"use server";

// M7 venue Server Actions. Each one checks the ADMIN role on the server first (FR-1.2).
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/dal";
import {
  createVenue, removeVenue, saveDefaultPlaylist, savePolicy, setVenueActive, updateVenue,
  type VenueErrors, type VenueInput,
} from "@/lib/venues";

function back(path: string, params: Record<string, string>): never {
  redirect(`${path}?${new URLSearchParams(params).toString()}`);
}

// ------------------------------------------------------------ venues
export type VenueFormState = { errors?: VenueErrors; values?: VenueInput };

function readVenueForm(f: FormData): VenueInput {
  return {
    name: String(f.get("name") ?? ""),
    type: String(f.get("type") ?? ""),
    location: String(f.get("location") ?? ""),
    companyId: String(f.get("companyId") ?? ""),
    baseSlotRate: String(f.get("baseSlotRate") ?? ""),
  };
}

export async function saveVenueAction(_prev: VenueFormState, formData: FormData): Promise<VenueFormState> {
  const admin = await requireRole("ADMIN");
  const input = readVenueForm(formData);
  const venueId = Number(formData.get("venueId") ?? 0);
  const result = venueId ? await updateVenue(admin.userId, venueId, input) : await createVenue(admin.userId, input);
  if (!result.ok) return { errors: result.errors, values: input };
  if (!venueId) back(`/admin/venues/${result.value}/policy`, { done: "created" }); // next: its policy (UC-03a)
  back("/admin/venues", { done: "Venue saved." });
}

export async function removeVenueAction(venueId: number) {
  const admin = await requireRole("ADMIN");
  const r = await removeVenue(admin.userId, venueId);
  back("/admin/venues", r.ok ? { done: r.message ?? "Done." } : { error: r.errors.form ?? "Could not remove." });
}

export async function setVenueActiveAction(venueId: number, active: boolean) {
  const admin = await requireRole("ADMIN");
  const r = await setVenueActive(admin.userId, venueId, active);
  back("/admin/venues", r.ok ? { done: r.message ?? "Done." } : { error: r.errors.form ?? "Could not save." });
}

export type PolicyFormState = { error?: string; done?: string };

export async function savePolicyAction(_prev: PolicyFormState, formData: FormData): Promise<PolicyFormState> {
  const admin = await requireRole("ADMIN");
  const venueId = Number(formData.get("venueId"));
  const banned = formData.getAll("banned").map(String);
  const r = await savePolicy(admin.userId, venueId, banned);
  if (!r.ok) return { error: r.errors.form };
  return { done: ["Policy saved.", r.message].filter(Boolean).join(" ") };
}

export async function savePlaylistAction(_prev: PolicyFormState, formData: FormData): Promise<PolicyFormState> {
  const admin = await requireRole("ADMIN");
  const venueId = Number(formData.get("venueId"));
  const adIds = formData.getAll("adId").map(String).filter(Boolean).map(Number);
  const r = await saveDefaultPlaylist(admin.userId, venueId, adIds);
  if (!r.ok) return { error: r.errors.form };
  return { done: `Default playlist saved (${new Set(adIds).size} ad(s)).` };
}
