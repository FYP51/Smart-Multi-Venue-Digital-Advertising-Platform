"use client";

import Link from "next/link";
import { useActionState } from "react";
import { updateAdAction, type AdFormState } from "@/app/actions/ads";
import type { AdInput } from "@/lib/ads";
import { AdFields } from "../../ad-fields";

export function EditAdForm({ adId, initial }: { adId: number; initial: AdInput }) {
  const [state, action, pending] = useActionState<AdFormState, FormData>(updateAdAction, {});
  const e = state.errors ?? {};
  return (
    <form key={JSON.stringify(state.values ?? null)} action={action} className="flex max-w-lg flex-col gap-4" noValidate>
      <input type="hidden" name="adId" value={adId} />
      {e.form && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{e.form}</p>}
      <AdFields v={state.values ?? initial} e={e} />
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="rounded-md bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-60">
          {pending ? "Saving…" : "Save changes"}
        </button>
        <Link href="/ads" className="rounded-md px-4 py-2 text-gray-700 hover:bg-gray-100">Cancel</Link>
      </div>
    </form>
  );
}
