"use server";

import { redirect } from "next/navigation";
import { attemptLogin, loginMessage } from "@/lib/login";
import { createSession, deleteSession, readSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";

export type LoginState = { error?: string; username?: string };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get("username") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!username.trim() || !password) {
    return { error: "Please enter both username and password.", username };
  }

  const result = await attemptLogin(username, password);
  if (!result.ok) return { error: loginMessage(result), username };

  await createSession({ userId: result.userId, role: result.role });
  redirect("/dashboard"); // UC-01 step 4: role-based home page
}

export async function logoutAction() {
  const session = await readSession();
  if (session) await logAudit(session.userId, "LOGOUT");
  await deleteSession();
  redirect("/login?reason=logout");
}
