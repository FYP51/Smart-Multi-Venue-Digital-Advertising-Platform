import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in · Smart Ads Platform" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 text-gray-900">
      <div className="w-full max-w-sm rounded-xl border border-gray-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold">Smart Multi-Venue Ads</h1>
        <p className="mb-6 mt-1 text-sm text-gray-500">Log in to the web portal</p>
        {/* useSearchParams() reads the URL at request time, so it sits behind Suspense */}
        <Suspense fallback={<p className="text-sm text-gray-500">Loading…</p>}>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
