"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveUserAction, type UserFormState } from "@/app/actions/users";

type Company = { company_id: number; name: string };
type Initial = { userId?: number; username: string; email: string; role: string; companyId: string };

const input = "rounded-md border px-3 py-2 font-normal";
const ok = "border-gray-300";
const bad = "border-red-500 bg-red-50"; // UC-02 5b: highlight the field

export function UserForm({ initial, companies, minPasswordLength }: { initial: Initial; companies: Company[]; minPasswordLength: number }) {
  const [state, formAction, pending] = useActionState<UserFormState, FormData>(saveUserAction, {});
  const values = state.values ?? initial;
  const errors = state.errors ?? {};
  const [role, setRole] = useState(values.role || "CM");
  const editing = !!initial.userId;

  return (
    // key: after a failed save the inputs show what was typed, not the original values
    <form key={JSON.stringify(state.values ?? null)} action={formAction} className="flex max-w-lg flex-col gap-4" noValidate>
      {initial.userId && <input type="hidden" name="userId" value={initial.userId} />}
      {errors.form && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{errors.form}</p>}

      <Field label="Username" error={errors.username}>
        <input name="username" defaultValue={values.username} className={`${input} ${errors.username ? bad : ok}`} />
      </Field>

      <Field label="Email" error={errors.email}>
        <input name="email" type="email" defaultValue={values.email} className={`${input} ${errors.email ? bad : ok}`} />
      </Field>

      <Field label="Role" error={errors.role}>
        <select name="role" value={role} onChange={(e) => setRole(e.target.value)} className={`${input} ${errors.role ? bad : ok}`}>
          <option value="ADMIN">Administrator</option>
          <option value="CM">Campaign Manager</option>
          <option value="ADVERTISER">Advertiser</option>
        </select>
      </Field>

      {role !== "ADMIN" && (
        <Field label="Company" error={errors.companyId}>
          <select name="companyId" defaultValue={values.companyId} className={`${input} ${errors.companyId ? bad : ok}`}>
            <option value="">— choose —</option>
            {companies.map((c) => (
              <option key={c.company_id} value={c.company_id}>{c.name}</option>
            ))}
          </select>
          <span className="text-xs font-normal text-gray-500">
            Not in the list? <Link href="/admin/companies" className="underline">Create the company</Link> first.
          </span>
        </Field>
      )}

      <Field
        label={editing ? "New password (leave empty to keep the current one)" : "Password"}
        error={errors.password}
      >
        <input name="password" type="password" autoComplete="new-password" className={`${input} ${errors.password ? bad : ok}`} />
        <span className="text-xs font-normal text-gray-500">At least {minPasswordLength} characters.</span>
      </Field>

      <div className="flex gap-3">
        <button type="submit" disabled={pending} className="rounded-md bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-60">
          {pending ? "Saving…" : editing ? "Save changes" : "Create user"}
        </button>
        <Link href="/admin/users" className="rounded-md px-4 py-2 text-gray-700 hover:bg-gray-100">Cancel</Link>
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
