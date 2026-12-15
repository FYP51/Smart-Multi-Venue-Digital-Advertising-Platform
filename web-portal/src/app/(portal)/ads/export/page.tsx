import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { exportChoices } from "@/lib/ads";
import { ExportForm } from "./export-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Export for edge · Smart Ads Platform" };

export default async function ExportPage() {
  const user = await requireRole("CM", "ADMIN");
  const venues = await exportChoices(user);
  return (
    <div className="max-w-2xl">
      <h1 className="mb-2 text-2xl font-semibold">Export for edge</h1>
      <p className="mb-6 text-sm text-gray-600">
        Downloads <code>ads.json</code>, <code>policy.json</code> and the ad videos for one venue as a zip. Unzip it into the
        laptop&apos;s <code>edge-client</code> folder and set <code>&quot;ads_file&quot;: &quot;ads.json&quot;</code> and{" "}
        <code>&quot;policy_file&quot;: &quot;policy.json&quot;</code> in <code>config.json</code>. (The automatic sync replaces this at 60 %.)
      </p>
      <ExportForm venues={venues} />
    </div>
  );
}
