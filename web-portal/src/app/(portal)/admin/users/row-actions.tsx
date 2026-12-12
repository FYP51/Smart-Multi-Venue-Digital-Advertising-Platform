"use client";

import Link from "next/link";
import {
  activateUserAction, deactivateUserAction, deleteUserAction, unlockUserAction,
} from "@/app/actions/users";

type Props = { userId: number; username: string; status: string; locked: boolean; isSelf: boolean };

const btn = "rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-100";

export function RowActions({ userId, username, status, locked, isSelf }: Props) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Link href={`/admin/users/${userId}/edit`} className={btn}>
        Edit
      </Link>

      {locked && (
        <form action={unlockUserAction.bind(null, userId)}>
          <button className={btn}>Unlock</button>
        </form>
      )}

      {!isSelf &&
        (status === "ACTIVE" ? (
          <form action={deactivateUserAction.bind(null, userId)}>
            <button className={btn}>Deactivate</button>
          </form>
        ) : (
          <form action={activateUserAction.bind(null, userId)}>
            <button className={btn}>Activate</button>
          </form>
        ))}

      {!isSelf && (
        <form
          action={deleteUserAction.bind(null, userId)}
          onSubmit={(e) => {
            if (!confirm(`Delete ${username}? The account can no longer log in and disappears from this list.`)) {
              e.preventDefault();
            }
          }}
        >
          <button className={`${btn} border-red-300 text-red-700 hover:bg-red-50`}>Delete</button>
        </form>
      )}
    </div>
  );
}
