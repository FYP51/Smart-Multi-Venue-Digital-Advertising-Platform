"use client";

import Link from "next/link";
import { removeVenueAction, setVenueActiveAction } from "@/app/actions/venues";

const btn = "rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-100";

export function VenueRowActions({ venueId, name, status, nodes }: { venueId: number; name: string; status: string; nodes: number }) {
  const warning = nodes
    ? `“${name}” has ${nodes} display node(s). It will be deactivated instead of removed. Continue?`
    : `Remove “${name}”? It will be hidden from the portal (soft delete).`;
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Link href={`/admin/venues/${venueId}/edit`} className={btn}>Edit</Link>
      <Link href={`/admin/venues/${venueId}/policy`} className={btn}>Policy</Link>
      <form action={setVenueActiveAction.bind(null, venueId, status !== "ACTIVE")}>
        <button className={btn}>{status === "ACTIVE" ? "Deactivate" : "Activate"}</button>
      </form>
      <form action={removeVenueAction.bind(null, venueId)} onSubmit={(e) => { if (!confirm(warning)) e.preventDefault(); }}>
        <button className={`${btn} border-red-300 text-red-700 hover:bg-red-50`}>Remove</button>
      </form>
    </div>
  );
}
