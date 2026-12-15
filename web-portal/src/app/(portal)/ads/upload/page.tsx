import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { maxUploadBytes } from "@/lib/ad-files";
import { UploadForm } from "./upload-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Upload ad · Smart Ads Platform" };

export default async function UploadAdPage() {
  await requireRole("CM");
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Upload ad</h1>
      <UploadForm maxMb={Math.round(maxUploadBytes() / 1048576)} />
    </div>
  );
}
