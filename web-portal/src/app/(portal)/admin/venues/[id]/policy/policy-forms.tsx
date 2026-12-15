"use client";

import { useActionState } from "react";
import { savePlaylistAction, savePolicyAction, type PolicyFormState } from "@/app/actions/venues";
import { AD_CATEGORIES } from "@/lib/categories";

type Ad = { adId: number; title: string; category: string; targetTag: string };

function Notice({ state }: { state: PolicyFormState }) {
  if (state.error) return <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state.done) return <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{state.done}</p>;
  return null;
}

// FR-2.2: banned ad categories for this venue (everything else is allowed)
export function PolicyForm({ venueId, banned }: { venueId: number; banned: string[] }) {
  const [state, action, pending] = useActionState<PolicyFormState, FormData>(savePolicyAction, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="venueId" value={venueId} />
      <Notice state={state} />
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-2 text-sm text-gray-600">Tick the categories this venue does not allow.</legend>
        {AD_CATEGORIES.map((c) => (
          <label key={c.value} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="banned" value={c.value} defaultChecked={banned.includes(c.value)} />
            {c.label}
          </label>
        ))}
      </fieldset>
      <button type="submit" disabled={pending} className="self-start rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60">
        {pending ? "Saving…" : "Save policy"}
      </button>
    </form>
  );
}

// FR-2.7: the ads (in order) played when no ad passes the decision engine
export function PlaylistForm({ venueId, playlist, ads, banned, slots }: {
  venueId: number; playlist: number[]; ads: Ad[]; banned: string[]; slots: number;
}) {
  const [state, action, pending] = useActionState<PolicyFormState, FormData>(savePlaylistAction, {});
  const allowed = ads.filter((a) => !banned.includes(a.category));
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="venueId" value={venueId} />
      <Notice state={state} />
      {allowed.length === 0 && (
        <p className="text-sm text-gray-500">This company has no active ads in an allowed category yet (upload ads in the Ad library).</p>
      )}
      {Array.from({ length: slots }, (_, i) => (
        <label key={i} className="flex items-center gap-3 text-sm">
          <span className="w-20 text-gray-600">Position {i + 1}</span>
          <select name="adId" defaultValue={playlist[i] ?? ""} className="flex-1 rounded-md border border-gray-300 px-3 py-2">
            <option value="">— empty —</option>
            {allowed.map((a) => (
              <option key={a.adId} value={a.adId}>{a.title} ({a.targetTag}, {a.category})</option>
            ))}
          </select>
        </label>
      ))}
      <p className="text-xs text-gray-500">Banned categories are not offered here. Save the policy first if you just changed it.</p>
      <button type="submit" disabled={pending} className="self-start rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60">
        {pending ? "Saving…" : "Save default playlist"}
      </button>
    </form>
  );
}
