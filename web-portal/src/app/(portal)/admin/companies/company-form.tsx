"use client";

import { useActionState } from "react";
import { createCompanyAction, type CompanyFormState } from "@/app/actions/users";

export function CompanyForm() {
  const [state, formAction, pending] = useActionState<CompanyFormState, FormData>(createCompanyAction, {});
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <div className="flex gap-2">
        <input
          name="name"
          placeholder="Company name"
          aria-label="Company name"
          className={`flex-1 rounded-md border px-3 py-2 ${state.error ? "border-red-500 bg-red-50" : "border-gray-300"}`}
        />
        <button type="submit" disabled={pending} className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-60">
          {pending ? "Adding…" : "Add company"}
        </button>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}
