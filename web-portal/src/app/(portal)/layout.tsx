import { Suspense, type ReactNode } from "react";
import { SESSION_TIMEOUT_MINUTES } from "@/lib/auth-config";
import { IdleLogout } from "./idle-logout";
import { Sidebar } from "./sidebar";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

// Every page inside (portal) needs a logged-in user. Each page checks the user
// itself through the DAL (requireUser / requireRole): the layout only draws the frame.
export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-gray-50 text-gray-900">
      <Suspense fallback={<aside className="w-60 shrink-0 border-r border-gray-200 bg-white" />}>
        <Sidebar />
      </Suspense>
      <main className="flex-1 p-8">{children}</main>
      <IdleLogout timeoutMinutes={SESSION_TIMEOUT_MINUTES} />
    </div>
  );
}
