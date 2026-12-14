import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { listVenues } from "@/lib/venues";
import { categoryLabel, VENUE_TYPES } from "@/lib/categories";
import { VenueRowActions } from "./venue-row-actions";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Venues · Smart Ads Platform" };

const typeLabel = (t: string) => VENUE_TYPES.find((v) => v.value === t)?.label ?? t;

export default async function VenuesPage({ searchParams }: PageProps<"/admin/venues">) {
  await requireRole("ADMIN");
  const { done, error } = await searchParams;
  const venues = await listVenues();

  return (
    <div className="max-w-6xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Venues</h1>
        <Link href="/admin/venues/new" className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
          Add venue
        </Link>
      </div>
      {typeof done === "string" && <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{done}</p>}
      {typeof error === "string" && <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Venue</th>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Type</th>
              <th className="px-4 py-3">Banned categories</th>
              <th className="px-4 py-3">Nodes</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {venues.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-gray-500">No venues yet.</td></tr>
            )}
            {venues.map((v) => (
              <tr key={v.venueId} className="border-b border-gray-100 last:border-0">
                <td className="px-4 py-3">
                  <p className="font-medium">{v.name}</p>
                  <p className="text-xs text-gray-500">{v.location}</p>
                </td>
                <td className="px-4 py-3 text-gray-600">{v.companyName}</td>
                <td className="px-4 py-3">{typeLabel(v.type)}</td>
                <td className="px-4 py-3 text-gray-600">{v.banned.length ? v.banned.map(categoryLabel).join(", ") : "—"}</td>
                <td className="px-4 py-3">{v.nodes}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${v.status === "ACTIVE" ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-700"}`}>
                    {v.status === "ACTIVE" ? "Active" : "Deactivated"}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <VenueRowActions venueId={v.venueId} name={v.name} status={v.status} nodes={v.nodes} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
