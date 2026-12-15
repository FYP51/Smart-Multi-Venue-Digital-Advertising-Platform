"use client";

import { deleteAdAction } from "@/app/actions/ads";

export function DeleteAdButton({ adId, title }: { adId: number; title: string }) {
  return (
    <form
      action={deleteAdAction.bind(null, adId)}
      onSubmit={(e) => {
        if (!confirm(`Delete “${title}”? It stops playing after the next export and leaves every default playlist.`)) e.preventDefault();
      }}
    >
      <button className="rounded border border-red-300 px-2 py-1 text-xs text-red-700 hover:bg-red-50">Delete</button>
    </form>
  );
}
