import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { listActiveCompanies } from "@/lib/users";
import { VenueForm } from "../venue-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Add venue · Smart Ads Platform" };

export default async function NewVenuePage() {
  await requireRole("ADMIN");
  const companies = await listActiveCompanies();
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Add venue</h1>
      <VenueForm initial={{ name: "", type: "", location: "", companyId: "", baseSlotRate: "" }} companies={companies} />
    </div>
  );
}
