import Link from "next/link";
import { requireUser } from "@/lib/dal";
import { menuFor, ROLE_LABELS } from "@/lib/menu";
import { logoutAction } from "@/app/actions/auth";

// Reads the session, so the layout renders it inside <Suspense>.
export async function Sidebar() {
  const user = await requireUser();

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-gray-200 bg-white">
      <div className="border-b border-gray-200 px-5 py-4">
        <p className="font-semibold">Smart Ads Platform</p>
        <p className="mt-2 text-sm">{user.username}</p>
        <p className="text-xs text-gray-500">
          {ROLE_LABELS[user.role]}
          {user.companyName ? ` · ${user.companyName}` : ""}
        </p>
      </div>

      <nav className="flex flex-1 flex-col gap-1 p-3" aria-label="Main menu">
        {menuFor(user.role).map((item) =>
          item.ready ? (
            <Link key={item.href} href={item.href} className="rounded-md px-3 py-2 text-sm hover:bg-gray-100">
              {item.label}
            </Link>
          ) : (
            <span
              key={item.href}
              className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-gray-400"
              title={`Comes with ${item.module}`}
            >
              {item.label}
              <span className="text-[10px] uppercase">soon</span>
            </span>
          ),
        )}
      </nav>

      <form action={logoutAction} className="border-t border-gray-200 p-3">
        <button type="submit" className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-gray-100">
          Log out
        </button>
      </form>
    </aside>
  );
}
