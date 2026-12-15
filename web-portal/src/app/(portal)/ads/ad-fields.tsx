// The tag fields shared by the upload and edit forms (FR-3.2).
import { AD_CATEGORIES, TARGET_TAGS } from "@/lib/categories";
import type { AdErrors, AdInput } from "@/lib/ads";

const input = "rounded-md border px-3 py-2 font-normal";
const ok = "border-gray-300";
const bad = "border-red-500 bg-red-50";
const TAG_HELP: Record<string, string> = {
  CHILD: "below 13",
  TEEN: "13 to 17",
  ADULT: "18 or above",
  FAMILY: "adult with child/teen",
};

export function AdFields({ v, e }: { v: AdInput; e: AdErrors }) {
  return (
    <>
      <Field label="Title" error={e.title}>
        <input name="title" defaultValue={v.title} className={`${input} ${e.title ? bad : ok}`} />
      </Field>
      <Field label="Target audience (one)" error={e.targetTag}>
        <select name="targetTag" defaultValue={v.targetTag} className={`${input} ${e.targetTag ? bad : ok}`}>
          <option value="">— choose —</option>
          {TARGET_TAGS.map((t) => <option key={t} value={t}>{t} ({TAG_HELP[t]})</option>)}
        </select>
      </Field>
      <Field label="Category" error={e.category} hint="Venues ban ads by category.">
        <select name="category" defaultValue={v.category} className={`${input} ${e.category ? bad : ok}`}>
          <option value="">— choose —</option>
          {AD_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </Field>
      <Field label="Importance (1 low – 10 high)" error={e.importance} hint="Higher plays first and comes back sooner.">
        <input name="importance" type="number" min={1} max={10} defaultValue={v.importance} className={`${input} ${e.importance ? bad : ok}`} />
      </Field>
    </>
  );
}

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {children}
      {hint && !error && <span className="text-xs font-normal text-gray-500">{hint}</span>}
      {error && <span className="text-xs font-normal text-red-700">{error}</span>}
    </label>
  );
}
