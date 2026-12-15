"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveVenueAction, type VenueFormState } from "@/app/actions/venues";
import { VENUE_TYPES } from "@/lib/categories";
import type { VenueInput } from "@/lib/venues";

type Company = { company_id: number; name: string };
const input = "rounded-md border px-3 py-2 font-normal";
const ok = "border-gray-300";
const bad = "border-red-500 bg-red-50";

export function VenueForm({ initial, venueId, companies }: { initial: VenueInput; venueId?: number; companies: Company[] }) {
  const [state, formAction, pending] = useActionState<VenueFormState, FormData>(saveVenueAction, {});
  const v = state.values ?? initial;
  const e = state.errors ?? {};

  return (
    <form key={JSON.stringify(state.values ?? null)} action={formAction} className="flex max-w-lg flex-col gap-4" noValidate>
      {venueId && <input type="hidden" name="venueId" value={venueId} />}
      {e.form && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{e.form}</p>}

      <Field label="Venue name" error={e.name}>
        <input name="name" defaultValue={v.name} className={`${input} ${e.name ? bad : ok}`} />
      </Field>
      <Field label="Company" error={e.companyId}>
        <select name="companyId" defaultValue={v.companyId} className={`${input} ${e.companyId ? bad : ok}`}>
          <option value="">— choose —</option>
          {companies.map((c) => <option key={c.company_id} value={c.company_id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Type" error={e.type}>
        <select name="type" defaultValue={v.type} className={`${input} ${e.type ? bad : ok}`}>
          <option value="">— choose —</option>
          {VENUE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </Field>
      <Field label="Location" error={e.location}>
        <input name="location" defaultValue={v.location} placeholder="e.g. Wah Cantt" className={`${input} ${e.location ? bad : ok}`} />
      </Field>
      <Field label="Base slot rate (optional, used for ROI later)" error={e.baseSlotRate}>
        <input name="baseSlotRate" inputMode="decimal" defaultValue={v.baseSlotRate} className={`${input} ${e.baseSlotRate ? bad : ok}`} />
      </Field>

      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="rounded-md bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-60">
          {pending ? "Saving…" : venueId ? "Save changes" : "Create venue"}
        </button>
        <Link href="/admin/venues" className="rounded-md px-4 py-2 text-gray-700 hover:bg-gray-100">Cancel</Link>
      </div>
    </form>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {children}
      {error && <span className="text-xs font-normal text-red-700">{error}</span>}
    </label>
  );
}
