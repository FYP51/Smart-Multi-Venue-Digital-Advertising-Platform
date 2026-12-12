import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { listCompanies } from "@/lib/users";
import { CompanyForm } from "./company-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Companies · Smart Ads Platform" };

// FR-1.5: the Administrator creates client companies; users are linked to them in the user form.
export default async function CompaniesPage({ searchParams }: PageProps<"/admin/companies">) {
  await requireRole("ADMIN");
  const { done } = await searchParams;
  const companies = await listCompanies();

  return (
    <div className="max-w-3xl">
      <h1 className="mb-6 text-2xl font-semibold">Companies</h1>
      {typeof done === "string" && (
        <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">Company “{done}” created.</p>
      )}
      <div className="mb-6 rounded-lg border border-gray-200 bg-white p-4">
        <CompanyForm />
      </div>
      <div className="rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Users</th>
            </tr>
          </thead>
          <tbody>
            {companies.map((c) => (
              <tr key={c.companyId} className="border-b border-gray-100 last:border-0">
                <td className="px-4 py-3 font-medium">{c.name}</td>
                <td className="px-4 py-3">{c.status === "ACTIVE" ? "Active" : c.status}</td>
                <td className="px-4 py-3 text-right">{c.users}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
