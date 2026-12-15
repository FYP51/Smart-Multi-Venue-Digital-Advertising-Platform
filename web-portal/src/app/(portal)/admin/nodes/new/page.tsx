import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { DEFAULT_ZONE, listActiveVenues } from "@/lib/nodes";
import { NodeForm } from "../node-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Register node · Smart Ads Platform" };

export default async function NewNodePage() {
  await requireRole("ADMIN");
  const venues = await listActiveVenues();
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Register display node</h1>
      <NodeForm initial={{ nodeId: "", name: "", venueId: "", ...DEFAULT_ZONE }} venues={venues} />
    </div>
  );
}
