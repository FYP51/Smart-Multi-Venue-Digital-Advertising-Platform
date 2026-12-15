// FR-1.2: each role sees only its own functions.
// "ready: false" items belong to modules that come later; they show as "coming soon".
import type { Role } from "@/generated/prisma/enums";

export type MenuItem = { label: string; href: string; ready: boolean; module: string };

const MENUS: Record<Role, MenuItem[]> = {
  ADMIN: [
    { label: "Dashboard", href: "/dashboard", ready: true, module: "M6" },
    { label: "Users", href: "/admin/users", ready: true, module: "M6" },
    { label: "Companies", href: "/admin/companies", ready: true, module: "M6" },
    { label: "Audit log", href: "/admin/audit", ready: true, module: "M6" },
    { label: "Venues & policies", href: "/admin/venues", ready: true, module: "M7" },
    { label: "Display nodes", href: "/admin/nodes", ready: true, module: "M7" },
  ],
  CM: [
    { label: "Dashboard", href: "/dashboard", ready: true, module: "M6" },
    { label: "Ad library", href: "/ads", ready: true, module: "M8" },
    { label: "Export for edge", href: "/ads/export", ready: true, module: "M8" },
    { label: "Campaigns", href: "/campaigns", ready: false, module: "60%" },
    { label: "Reports", href: "/reports", ready: false, module: "60%" },
  ],
  ADVERTISER: [
    { label: "Dashboard", href: "/dashboard", ready: true, module: "M6" },
    { label: "My campaigns", href: "/campaigns", ready: false, module: "60%" },
    { label: "Reports", href: "/reports", ready: false, module: "60%" },
  ],
};

export function menuFor(role: Role): MenuItem[] {
  return MENUS[role];
}

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrator",
  CM: "Campaign Manager",
  ADVERTISER: "Advertiser",
};
