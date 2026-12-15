import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/dal";
import { listActiveCompanies } from "@/lib/users";
import { getVenueForEdit } from "@/lib/venues";
import { VenueForm } from "../../venue-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Edit venue · Smart Ads Platform" };

export default async function EditVenuePage({ params }: PageProps<"/admin/venues/[id]/edit">) {
  await requireRole("ADMIN");
  const { id } = await params;
  const venue = Number.isInteger(Number(id)) ? await getVenueForEdit(Number(id)) : null;
  if (!venue) notFound();
  const companies = await listActiveCompanies();
  const { venueId, ...initial } = venue;
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Edit venue: {venue.name}</h1>
      <VenueForm initial={initial} venueId={venueId} companies={companies} />
    </div>
  );
}
