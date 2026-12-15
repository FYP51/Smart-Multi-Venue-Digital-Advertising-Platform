import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/dal";
import { getNodeForEdit, listActiveVenues } from "@/lib/nodes";
import { NodeForm, RegenerateKey } from "../../node-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Edit node · Smart Ads Platform" };

export default async function EditNodePage({ params }: PageProps<"/admin/nodes/[nodeId]/edit">) {
  await requireRole("ADMIN");
  const { nodeId } = await params;
  const node = await getNodeForEdit(decodeURIComponent(nodeId));
  if (!node) notFound();
  const venues = await listActiveVenues();
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="mb-6 text-2xl font-semibold">Edit node <span className="font-mono">{node.nodeId}</span></h1>
        <NodeForm initial={node} editing={node.nodeId} venues={venues} />
      </div>
      <RegenerateKey nodeId={node.nodeId} />
    </div>
  );
}
