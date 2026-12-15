"use client";

import Link from "next/link";
import { removeNodeAction } from "@/app/actions/nodes";

const btn = "rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-100";

export function NodeRowActions({ nodeId }: { nodeId: string }) {
  return (
    <div className="flex justify-end gap-2">
      <Link href={`/admin/nodes/${encodeURIComponent(nodeId)}/edit`} className={btn}>Edit</Link>
      <form
        action={removeNodeAction.bind(null, nodeId)}
        onSubmit={(e) => { if (!confirm(`Remove node ${nodeId}? Its API key stops working.`)) e.preventDefault(); }}
      >
        <button className={`${btn} border-red-300 text-red-700 hover:bg-red-50`}>Remove</button>
      </form>
    </div>
  );
}
