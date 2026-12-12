"use client";

import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { loginAction, type LoginState } from "@/app/actions/auth";

const NOTICES: Record<string, string> = {
  expired: "You were logged out because there was no activity for too long. Please log in again.",
  logout: "You have logged out.",
  ended: "Your session has ended. Please log in again.",
};

export function LoginForm() {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginAction, {});
  const reason = useSearchParams().get("reason");
  const notice = reason ? NOTICES[reason] : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {notice && !state.error && (
        <p role="status" className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-800">
          {notice}
        </p>
      )}
      {state.error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium">
        Username
        <input
          name="username"
          autoComplete="username"
          defaultValue={state.username}
          required
          className="rounded-md border border-gray-300 px-3 py-2 font-normal"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="rounded-md border border-gray-300 px-3 py-2 font-normal"
        />
      </label>

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-700 disabled:opacity-60"
      >
        {pending ? "Checking…" : "Log in"}
      </button>
    </form>
  );
}
