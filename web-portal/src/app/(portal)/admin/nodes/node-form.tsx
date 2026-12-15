"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { regenerateKeyAction, saveNodeAction, type NodeFormState } from "@/app/actions/nodes";
import type { NodeInput } from "@/lib/nodes";

type Venue = { venueId: number; label: string };
const input = "rounded-md border px-3 py-2 font-normal";
const ok = "border-gray-300";
const bad = "border-red-500 bg-red-50";

/** UC-04 step 4: the API key is shown once. Only its bcrypt hash is stored. */
export function KeyOnce({ nodeId, apiKey }: { nodeId: string; apiKey: string }) {
  return (
    <div role="status" className="flex max-w-xl flex-col gap-3 rounded-lg border border-amber-300 bg-amber-50 p-5">
      <h2 className="font-semibold">API key for node {nodeId}</h2>
      <code data-testid="api-key" className="select-all break-all rounded bg-white px-3 py-2 font-mono text-sm">{apiKey}</code>
      <p className="text-sm text-amber-900">
        Copy it now and keep it with the edge laptop. It is not shown again. If it is lost, use “New API key” on the edit page.
      </p>
      <Link href="/admin/nodes" className="self-start rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
        Done
      </Link>
    </div>
  );
}

/**
 * True while `apiKey` may be shown. Next.js keeps pages you leave alive but hidden
 * (React Activity), so without this the key would still be there on "Back".
 * Hiding a page runs effect cleanups; the setTimeout skips React's development-only
 * "mount, clean up, mount again" check, which would otherwise hide the key at once.
 */
function useShowOnce(apiKey: string | undefined): boolean {
  const [forgotten, setForgotten] = useState<string>();
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      setTimeout(() => { if (!alive.current && apiKey) setForgotten(apiKey); }, 0);
    };
  }, [apiKey]);
  return !!apiKey && apiKey !== forgotten;
}

export function NodeForm({ initial, editing, venues }: { initial: NodeInput; editing?: string; venues: Venue[] }) {
  const [state, formAction, pending] = useActionState<NodeFormState, FormData>(saveNodeAction, {});
  const showKey = useShowOnce(state.apiKey);
  if (showKey && state.apiKey && state.savedNodeId) return <KeyOnce nodeId={state.savedNodeId} apiKey={state.apiKey} />;
  const v = state.values ?? initial;
  const e = state.errors ?? {};

  return (
    <form key={JSON.stringify(state.values ?? null)} action={formAction} className="flex max-w-xl flex-col gap-4" noValidate>
      {editing && <input type="hidden" name="editing" value={editing} />}
      {e.form && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{e.form}</p>}

      <Field label="Node ID" error={e.nodeId} hint={editing ? "The ID cannot change." : "e.g. N-03 (letters, numbers, dash)"}>
        <input name="nodeId" defaultValue={v.nodeId} disabled={!!editing} className={`${input} font-mono ${e.nodeId ? bad : ok} disabled:bg-gray-100`} />
      </Field>
      <Field label="Screen name" error={e.name}>
        <input name="name" defaultValue={v.name} placeholder="e.g. Food court main screen" className={`${input} ${e.name ? bad : ok}`} />
      </Field>
      <Field label="Venue" error={e.venueId}>
        <select name="venueId" defaultValue={v.venueId} className={`${input} ${e.venueId ? bad : ok}`}>
          <option value="">— choose —</option>
          {venues.map((x) => <option key={x.venueId} value={x.venueId}>{x.label}</option>)}
        </select>
      </Field>

      <fieldset className="rounded-lg border border-gray-200 p-4">
        <legend className="px-1 text-sm font-medium">Camera viewing zone (UC-04a)</legend>
        <p className="mb-3 text-xs text-gray-500">
          Fractions of the camera frame, 0 to 1. Only people inside this box are counted. Default: the middle 80 %.
        </p>
        <div className="grid grid-cols-4 gap-3">
          {(["zoneX", "zoneY", "zoneW", "zoneH"] as const).map((k, i) => (
            <label key={k} className="flex flex-col gap-1 text-xs font-medium">
              {["x (left)", "y (top)", "width", "height"][i]}
              <input name={k} inputMode="decimal" defaultValue={v[k]} className={`${input} ${e.zone ? bad : ok}`} />
            </label>
          ))}
        </div>
        {e.zone && <p className="mt-2 text-xs text-red-700">{e.zone}</p>}
        <ZonePreview x={+v.zoneX} y={+v.zoneY} w={+v.zoneW} h={+v.zoneH} />
      </fieldset>

      <div className="grid grid-cols-2 gap-4">
        <Field label="Family closeness" error={e.closeness} hint="× average body width (FR-4.4)">
          <input name="closeness" inputMode="decimal" defaultValue={v.closeness} className={`${input} ${e.closeness ? bad : ok}`} />
        </Field>
        <Field label="Max family size" error={e.maxFamilySize} hint="FR-4.5">
          <input name="maxFamilySize" inputMode="numeric" defaultValue={v.maxFamilySize} className={`${input} ${e.maxFamilySize ? bad : ok}`} />
        </Field>
      </div>

      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="rounded-md bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-60">
          {pending ? "Saving…" : editing ? "Save changes" : "Register node"}
        </button>
        <Link href="/admin/nodes" className="rounded-md px-4 py-2 text-gray-700 hover:bg-gray-100">Cancel</Link>
      </div>
    </form>
  );
}

export function RegenerateKey({ nodeId }: { nodeId: string }) {
  const [state, action, pending] = useActionState<NodeFormState, FormData>(regenerateKeyAction, {});
  const showKey = useShowOnce(state.apiKey);
  if (showKey && state.apiKey) return <KeyOnce nodeId={nodeId} apiKey={state.apiKey} />;
  return (
    <form
      action={action}
      onSubmit={(e) => { if (!confirm(`Make a new API key for ${nodeId}? The old key stops working.`)) e.preventDefault(); }}
      className="flex max-w-xl flex-col gap-2 rounded-lg border border-gray-200 bg-white p-4"
    >
      <input type="hidden" name="nodeId" value={nodeId} />
      <h2 className="font-semibold">API key</h2>
      <p className="text-sm text-gray-600">The key was shown once when the node was registered. Make a new one if it was lost.</p>
      {state.errors?.form && <p role="alert" className="text-sm text-red-700">{state.errors.form}</p>}
      <button disabled={pending} className="self-start rounded-md border border-gray-300 px-3 py-1.5 text-sm hover:bg-gray-100">New API key</button>
    </form>
  );
}

function ZonePreview({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  if (![x, y, w, h].every(Number.isFinite)) return null;
  const c = (n: number) => Math.max(0, Math.min(1, n)) * 100;
  return (
    <div aria-hidden className="relative mt-3 aspect-video w-48 rounded border border-gray-300 bg-gray-800">
      <div className="absolute border-2 border-green-400 bg-green-400/20" style={{ left: `${c(x)}%`, top: `${c(y)}%`, width: `${c(w)}%`, height: `${c(h)}%` }} />
      <span className="absolute bottom-1 right-1 text-[10px] text-gray-300">saved zone</span>
    </div>
  );
}

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {children}
      {hint && !error && <span className="text-xs font-normal text-gray-500">{hint}</span>}
      {error && <span className="text-xs font-normal text-red-700">{error}</span>}
    </label>
  );
}
