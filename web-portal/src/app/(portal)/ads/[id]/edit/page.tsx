import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/dal";
import { getAdForEdit } from "@/lib/ads";
import { EditAdForm } from "./edit-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Edit ad · Smart Ads Platform" };

export default async function EditAdPage({ params }: PageProps<"/ads/[id]/edit">) {
  const cm = await requireRole("CM");
  const { id } = await params;
  const ad = await getAdForEdit({ userId: cm.userId, companyId: cm.companyId }, Number(id));
  if (!ad) notFound();
  return (
    <div className="flex flex-col gap-6 md:flex-row">
      <div className="flex-1">
        <h1 className="mb-6 text-2xl font-semibold">Edit ad {ad.adId}</h1>
        <EditAdForm adId={ad.adId} initial={ad.input} />
      </div>
      <div className="w-full max-w-sm">
        {ad.hasFile ? (
          <video src={`/api/ads/${ad.adId}/video`} controls preload="metadata" className="w-full rounded-lg bg-black" />
        ) : (
          <p className="rounded-lg border border-dashed border-gray-300 p-4 text-sm text-gray-500">
            This sample ad&apos;s video is only on the edge laptop (ads_cache), so there is no preview.
          </p>
        )}
        <p className="mt-2 text-xs text-gray-500">Length: {ad.durationSec} s. To change the video, upload it as a new ad.</p>
      </div>
    </div>
  );
}
