"use client";

import { useState } from "react";

type Choice = { venueId: number; name: string; nodes: { nodeId: string; name: string }[] };

/** A plain link to the zip route, so the browser downloads it normally. */
export function ExportForm({ venues }: { venues: Choice[] }) {
  const [venueId, setVenueId] = useState(venues[0]?.venueId ?? 0);
  const venue = venues.find((v) => v.venueId === venueId);
  const [nodeId, setNodeId] = useState(venue?.nodes[0]?.nodeId ?? "");
  if (!venues.length) return <p className="text-sm text-gray-500">There are no active venues for your company yet. Ask the Administrator to add one.</p>;

  const href = `/api/edge-export?${new URLSearchParams({ venueId: String(venueId), ...(nodeId ? { nodeId } : {}) })}`;
  return (
    <div className="flex max-w-lg flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Venue
        <select
          value={venueId}
          onChange={(e) => {
            const id = Number(e.target.value);
            setVenueId(id);
            setNodeId(venues.find((v) => v.venueId === id)?.nodes[0]?.nodeId ?? "");
          }}
          className="rounded-md border border-gray-300 px-3 py-2 font-normal"
        >
          {venues.map((v) => <option key={v.venueId} value={v.venueId}>{v.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Display node (gives the camera zone)
        <select value={nodeId} onChange={(e) => setNodeId(e.target.value)} className="rounded-md border border-gray-300 px-3 py-2 font-normal">
          {venue?.nodes.map((n) => <option key={n.nodeId} value={n.nodeId}>{n.nodeId} – {n.name}</option>)}
          <option value="">No node (default zone)</option>
        </select>
      </label>
      <a href={href} download className="self-start rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
        Download zip
      </a>
    </div>
  );
}
