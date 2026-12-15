import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/dal";
import { getPolicy, MAX_DEFAULT_PLAYLIST } from "@/lib/venues";
import { PlaylistForm, PolicyForm } from "./policy-forms";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Venue policy · Smart Ads Platform" };

// UC-03a: venue playback policy, plus the default playlist (FR-2.2, FR-2.7)
export default async function VenuePolicyPage({ params, searchParams }: PageProps<"/admin/venues/[id]/policy">) {
  await requireRole("ADMIN");
  const { id } = await params;
  const { done } = await searchParams;
  const policy = Number.isInteger(Number(id)) ? await getPolicy(Number(id)) : null;
  if (!policy) notFound();
  const slots = Math.min(MAX_DEFAULT_PLAYLIST, Math.max(5, policy.playlist.length + 1));

  return (
    <div className="max-w-5xl">
      <Link href="/admin/venues" className="text-sm text-gray-500 hover:underline">← Venues</Link>
      <h1 className="mb-1 mt-2 text-2xl font-semibold">{policy.name}: playback policy</h1>
      <p className="mb-6 text-sm text-gray-500">{policy.companyName}</p>
      {done === "created" && (
        <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          Venue created. Now set its banned categories and default playlist.
        </p>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-3 font-semibold">Banned categories</h2>
          <PolicyForm venueId={policy.venueId} banned={policy.banned} />
        </section>
        <section className="rounded-lg border border-gray-200 bg-white p-5">
          <h2 className="mb-1 font-semibold">Default playlist</h2>
          <p className="mb-3 text-sm text-gray-500">Played when no ad passes the decision engine.</p>
          <PlaylistForm venueId={policy.venueId} playlist={policy.playlist} ads={policy.ads} banned={policy.banned} slots={slots} />
        </section>
      </div>
    </div>
  );
}
