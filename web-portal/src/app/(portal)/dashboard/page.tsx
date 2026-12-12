import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/dal";
import { menuFor, ROLE_LABELS } from "@/lib/menu";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Dashboard · Smart Ads Platform" };

// UC-01 step 4: the home page for the user's role.
export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const user = await requireUser();
  const { denied } = await searchParams;
  const items = menuFor(user.role).filter((i) => i.href !== "/dashboard");

  return (
    <div className="max-w-3xl">
      {denied && (
        <p role="alert" className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Your role cannot open that page.
        </p>
      )}
      <h1 className="text-2xl font-semibold">Welcome, {user.username}</h1>
      <p className="mt-1 text-gray-600">
        Logged in as <strong>{ROLE_LABELS[user.role]}</strong>
        {user.companyName ? ` for ${user.companyName}` : ""}.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {items.map((item) =>
          item.ready ? (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-lg border border-gray-200 bg-white p-4 hover:border-gray-400"
            >
              <p className="font-medium">{item.label}</p>
              <p className="text-sm text-gray-500">Open</p>
            </Link>
          ) : (
            <div key={item.href} className="rounded-lg border border-dashed border-gray-300 p-4 text-gray-400">
              <p className="font-medium">{item.label}</p>
              <p className="text-sm">Comes with {item.module}</p>
            </div>
          ),
        )}
      </div>
    </div>
  );
}
