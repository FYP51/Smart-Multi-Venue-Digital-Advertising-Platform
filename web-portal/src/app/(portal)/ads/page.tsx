import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { listAds } from "@/lib/ads";
import { categoryLabel } from "@/lib/categories";
import { DeleteAdButton } from "./delete-ad-button";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Ad library · Smart Ads Platform" };

const TAG_STYLE: Record<string, string> = {
  CHILD: "bg-sky-100 text-sky-800",
  TEEN: "bg-violet-100 text-violet-800",
  ADULT: "bg-gray-200 text-gray-800",
  FAMILY: "bg-amber-100 text-amber-800",
};

// UC-05 Manage Ad Library (FR-3.1, FR-3.2)
export default async function AdsPage({ searchParams }: PageProps<"/ads">) {
  const cm = await requireRole("CM");
  const { done, error } = await searchParams;
  const ads = await listAds({ userId: cm.userId, companyId: cm.companyId });

  return (
    <div className="max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Ad library</h1>
          <p className="text-sm text-gray-500">{cm.companyName}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/ads/export" className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-100">Export for edge</Link>
          <Link href="/ads/upload" className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">Upload ad</Link>
        </div>
      </div>
      {typeof done === "string" && <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{done}</p>}
      {typeof error === "string" && <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Target</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Importance</th>
              <th className="px-4 py-3">Length</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {ads.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-gray-500">No ads yet. Upload the first one.</td></tr>
            )}
            {ads.map((a) => (
              <tr key={a.adId} className="border-b border-gray-100 last:border-0">
                <td className="px-4 py-3 text-gray-500">{a.adId}</td>
                <td className="px-4 py-3">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-xs text-gray-500">{a.hasFile ? "video in portal" : `on edge laptop only (${a.fileName})`}</p>
                </td>
                <td className="px-4 py-3"><span className={`rounded-full px-2 py-0.5 text-xs ${TAG_STYLE[a.targetTag]}`}>{a.targetTag}</span></td>
                <td className="px-4 py-3">{categoryLabel(a.category)}</td>
                <td className="px-4 py-3">{a.importance} / 10</td>
                <td className="px-4 py-3">{a.durationSec} s</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <Link href={`/ads/${a.adId}/edit`} className="rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-100">Edit</Link>
                    <DeleteAdButton adId={a.adId} title={a.title} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
