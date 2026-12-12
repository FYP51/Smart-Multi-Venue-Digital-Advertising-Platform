// M6 tests: run with  npm run test:m6
// They use the database in .env, create their own users (names start with "t6_"),
// and remove everything they created at the end.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { attemptLogin, loginMessage } from "@/lib/login";
import {
  createCompany, createUser, deleteUser, listUsers, setUserStatus, unlockUser, updateUser,
  validateUserInput, type UserInput,
} from "@/lib/users";
import { menuFor } from "@/lib/menu";
import { signSession, verifySessionToken } from "@/lib/session-token";
import { LOGIN_LOCK_MINUTES, LOGIN_MAX_ATTEMPTS, SESSION_TIMEOUT_MINUTES } from "@/lib/auth-config";

process.env.SESSION_SECRET ??= "test-secret-for-the-m6-tests-0123456789abcdef";

const P = `t6_${Date.now().toString(36)}_`; // unique prefix for this run
const PASSWORD = "Correct#Pass1";
let companyId: number;
let adminId: number; // acting administrator for the user-management tests

async function makeUser(name: string, extra: Partial<{ role: "ADMIN" | "CM" | "ADVERTISER"; status: "ACTIVE" | "DEACTIVATED" }> = {}) {
  const role = extra.role ?? "CM";
  const u = await prisma.user.create({
    data: {
      username: P + name,
      email: `${P}${name}@test.local`,
      password_hash: await bcrypt.hash(PASSWORD, 4),
      role,
      status: extra.status ?? "ACTIVE",
      company_id: role === "ADMIN" ? null : companyId,
    },
  });
  return u.user_id;
}

const form = (over: Partial<UserInput> = {}): UserInput => ({
  username: `${P}new`, email: `${P}new@test.local`, role: "CM", companyId: String(companyId), password: "Secret#123", ...over,
});

before(async () => {
  companyId = (await prisma.company.create({ data: { name: `${P}Company` } })).company_id;
  adminId = await makeUser("admin", { role: "ADMIN" });
});

after(async () => {
  const ids = (await prisma.user.findMany({ where: { username: { startsWith: P } } })).map((u) => u.user_id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ user_id: { in: ids } }, { details: { contains: P } }] } });
  await prisma.user.deleteMany({ where: { user_id: { in: ids } } });
  await prisma.company.deleteMany({ where: { name: { startsWith: P } } });
  await prisma.$disconnect();
});

// =========================================================== UC-01 login
describe("UC-01 login (FR-1.1, SEC-2, SEC-11)", () => {
  test("right username and password logs in and resets the counter", async () => {
    const id = await makeUser("ok");
    await prisma.user.update({ where: { user_id: id }, data: { failed_attempts: 3 } });
    const r = await attemptLogin(P + "ok", PASSWORD);
    assert.equal(r.ok, true);
    const u = await prisma.user.findUniqueOrThrow({ where: { user_id: id } });
    assert.equal(u.failed_attempts, 0);
  });

  test("3a: wrong password is refused and counted", async () => {
    const id = await makeUser("wrong");
    const r = await attemptLogin(P + "wrong", "nope");
    assert.deepEqual(r, { ok: false, reason: "invalid", attemptsLeft: LOGIN_MAX_ATTEMPTS - 1 });
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { user_id: id } })).failed_attempts, 1);
  });

  test("3a: unknown username gives the same message as a wrong password", async () => {
    const r = await attemptLogin(P + "ghost", "whatever");
    assert.equal(r.ok, false);
    assert.equal(loginMessage(r), "Wrong username or password.");
  });

  test("3b: deactivated account is refused even with the right password", async () => {
    await makeUser("off", { status: "DEACTIVATED" });
    const r = await attemptLogin(P + "off", PASSWORD);
    assert.deepEqual(r, { ok: false, reason: "deactivated" });
  });

  test("3b: deactivated account with a wrong password only says wrong password", async () => {
    await makeUser("off2", { status: "DEACTIVATED" });
    const r = await attemptLogin(P + "off2", "nope");
    assert.equal(r.ok === false && r.reason, "invalid");
  });

  test("deleted (soft-deleted) user cannot log in", async () => {
    const id = await makeUser("gone");
    await prisma.user.update({ where: { user_id: id }, data: { status: "DELETED" } });
    const r = await attemptLogin(P + "gone", PASSWORD);
    assert.equal(r.ok === false && r.reason, "invalid");
  });

  test(`3c: ${LOGIN_MAX_ATTEMPTS} wrong passwords lock the account for ${LOGIN_LOCK_MINUTES} minutes`, async () => {
    const id = await makeUser("lockme");
    const now = new Date("2026-12-11T10:00:00Z");
    let r;
    for (let i = 0; i < LOGIN_MAX_ATTEMPTS; i++) r = await attemptLogin(P + "lockme", "nope", now);
    assert.deepEqual(r, { ok: false, reason: "locked", minutesLeft: LOGIN_LOCK_MINUTES });
    const u = await prisma.user.findUniqueOrThrow({ where: { user_id: id } });
    assert.equal(u.locked_until?.getTime(), now.getTime() + LOGIN_LOCK_MINUTES * 60000);
  });

  test("3c: while locked, even the right password is refused", async () => {
    const id = await makeUser("locked");
    const now = new Date("2026-12-11T10:00:00Z");
    await prisma.user.update({ where: { user_id: id }, data: { locked_until: new Date(now.getTime() + 10 * 60000) } });
    const r = await attemptLogin(P + "locked", PASSWORD, now);
    assert.deepEqual(r, { ok: false, reason: "locked", minutesLeft: 10 });
  });

  test("3c: after the lock time the right password works again", async () => {
    const id = await makeUser("unlocked");
    const now = new Date("2026-12-11T10:00:00Z");
    await prisma.user.update({ where: { user_id: id }, data: { locked_until: new Date(now.getTime() - 1000) } });
    const r = await attemptLogin(P + "unlocked", PASSWORD, now);
    assert.equal(r.ok, true);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { user_id: id } })).locked_until, null);
  });

  test("the last attempts warn how many are left", () => {
    assert.match(loginMessage({ ok: false, reason: "invalid", attemptsLeft: 2 }), /2 attempt\(s\) left/);
    assert.match(loginMessage({ ok: false, reason: "locked", minutesLeft: 15 }), /15 minute/);
  });

  test("SEC-10: every attempt is written to the audit log", async () => {
    const id = await makeUser("audited");
    await attemptLogin(P + "audited", "nope");
    await attemptLogin(P + "audited", PASSWORD);
    const actions = (await prisma.auditLog.findMany({ where: { user_id: id }, orderBy: { log_id: "asc" } })).map((a) => a.action);
    assert.deepEqual(actions, ["LOGIN_FAILED", "LOGIN_SUCCESS"]);
  });
});

// =========================================================== session token
describe("Session (FR-1.4, SEC-3)", () => {
  test("a signed token round-trips", async () => {
    const token = await signSession({ userId: 7, role: "CM" });
    assert.deepEqual(await verifySessionToken(token), { userId: 7, role: "CM" });
  });

  test(`token expires after ${SESSION_TIMEOUT_MINUTES} minutes`, async () => {
    const token = await signSession({ userId: 7, role: "CM" });
    const { exp, iat } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    assert.equal(exp - iat, SESSION_TIMEOUT_MINUTES * 60);
  });

  test("a changed token is rejected", async () => {
    const token = await signSession({ userId: 7, role: "CM" });
    const [h, , s] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ userId: 1, role: "ADMIN", exp: 9999999999 })).toString("base64url");
    assert.equal(await verifySessionToken(`${h}.${forged}.${s}`), null);
  });

  test("missing or garbage token is rejected", async () => {
    assert.equal(await verifySessionToken(undefined), null);
    assert.equal(await verifySessionToken("abc.def.ghi"), null);
  });
});

// =========================================================== FR-1.2 menu
describe("FR-1.2 role-based menu", () => {
  const hrefs = (role: "ADMIN" | "CM" | "ADVERTISER") => menuFor(role).map((i) => i.href);
  test("only the Administrator sees user management", () => {
    assert.ok(hrefs("ADMIN").includes("/admin/users"));
    assert.ok(!hrefs("CM").some((h) => h.startsWith("/admin")));
    assert.ok(!hrefs("ADVERTISER").some((h) => h.startsWith("/admin")));
  });
  test("the Campaign Manager sees the ad library", () => {
    assert.ok(hrefs("CM").includes("/ads"));
    assert.ok(!hrefs("ADVERTISER").includes("/ads"));
  });
});

// =========================================================== UC-02
describe("UC-02 user management (FR-1.3, FR-1.5)", () => {
  test("5b: missing fields are reported per field", () => {
    const e = validateUserInput({ username: "", email: "", role: "", companyId: "", password: "" }, "create");
    assert.deepEqual(Object.keys(e).sort(), ["email", "password", "role", "username"]);
  });

  test("CM and Advertiser need a company; Admin does not", () => {
    assert.ok(validateUserInput(form({ companyId: "" }), "create").companyId);
    assert.equal(validateUserInput(form({ role: "ADMIN", companyId: "" }), "create").companyId, undefined);
  });

  test("short password and bad email are refused", () => {
    const e = validateUserInput(form({ password: "short", email: "not-an-email" }), "create");
    assert.ok(e.password && e.email);
  });

  test("on edit, an empty password keeps the old one", () => {
    assert.equal(validateUserInput(form({ password: "" }), "edit").password, undefined);
  });

  test("create stores a bcrypt hash, never the password (SEC-2)", async () => {
    const r = await createUser(adminId, form({ username: `${P}created`, email: `${P}created@test.local` }));
    assert.ok(r.ok);
    const u = await prisma.user.findUniqueOrThrow({ where: { user_id: r.ok ? r.value : 0 } });
    assert.notEqual(u.password_hash, "Secret#123");
    assert.ok(await bcrypt.compare("Secret#123", u.password_hash));
  });

  test("an Administrator is saved without a company", async () => {
    const r = await createUser(adminId, form({ username: `${P}admin2`, email: `${P}admin2@test.local`, role: "ADMIN", companyId: String(companyId) }));
    assert.ok(r.ok);
    const u = await prisma.user.findUniqueOrThrow({ where: { user_id: r.ok ? r.value : 0 } });
    assert.equal(u.company_id, null);
  });

  test("5a: duplicate username or email is refused", async () => {
    await makeUser("dup");
    const a = await createUser(adminId, form({ username: `${P}dup`, email: `${P}other@test.local` }));
    const b = await createUser(adminId, form({ username: `${P}other`, email: `${P.toUpperCase()}DUP@TEST.LOCAL` }));
    assert.ok(!a.ok && a.errors.username);
    assert.ok(!b.ok && b.errors.email, "email check ignores upper/lower case");
  });

  test("edit changes the role and records it in the audit log", async () => {
    const id = await makeUser("promote");
    const r = await updateUser(adminId, id, form({ username: `${P}promote`, email: `${P}promote@test.local`, role: "ADVERTISER", password: "" }));
    assert.ok(r.ok);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { user_id: id } })).role, "ADVERTISER");
    const log = await prisma.auditLog.findFirst({ where: { action: "USER_ROLE_CHANGED", details: { contains: `${P}promote` } } });
    assert.ok(log);
  });

  test("edit with a new password resets it", async () => {
    const id = await makeUser("reset");
    await updateUser(adminId, id, form({ username: `${P}reset`, email: `${P}reset@test.local`, password: "Brand#New1" }));
    assert.equal((await attemptLogin(`${P}reset`, "Brand#New1")).ok, true);
  });

  test("deactivate stops login; activate allows it again", async () => {
    const id = await makeUser("toggle");
    assert.ok((await setUserStatus(adminId, id, "DEACTIVATED")).ok);
    assert.equal((await attemptLogin(`${P}toggle`, PASSWORD)).ok, false);
    assert.ok((await setUserStatus(adminId, id, "ACTIVE")).ok);
    assert.equal((await attemptLogin(`${P}toggle`, PASSWORD)).ok, true);
  });

  test("5c: delete is a soft delete: the row stays but is hidden and cannot log in", async () => {
    const id = await makeUser("soft");
    assert.ok((await deleteUser(adminId, id)).ok);
    const row = await prisma.user.findUnique({ where: { user_id: id } });
    assert.equal(row?.status, "DELETED", "row still exists");
    assert.ok(!(await listUsers()).some((u) => u.userId === id), "hidden from the list");
    assert.equal((await attemptLogin(`${P}soft`, PASSWORD)).ok, false);
  });

  test("an Administrator cannot deactivate, delete or demote themselves", async () => {
    assert.ok(!(await setUserStatus(adminId, adminId, "DEACTIVATED")).ok);
    assert.ok(!(await deleteUser(adminId, adminId)).ok);
    const r = await updateUser(adminId, adminId, form({ username: `${P}admin`, email: `${P}admin@test.local`, role: "CM", password: "" }));
    assert.ok(!r.ok && r.errors.role);
  });

  test("unlock clears a lock early", async () => {
    const id = await makeUser("unlockme");
    await prisma.user.update({ where: { user_id: id }, data: { locked_until: new Date(Date.now() + 600000), failed_attempts: 0 } });
    assert.ok((await unlockUser(adminId, id)).ok);
    assert.equal((await attemptLogin(`${P}unlockme`, PASSWORD)).ok, true);
  });

  test("FR-1.5: companies are created once per name", async () => {
    const a = await createCompany(adminId, `${P}Acme`);
    const b = await createCompany(adminId, `${P}ACME`);
    assert.ok(a.ok);
    assert.ok(!b.ok && b.errors.form);
    assert.ok(!(await createCompany(adminId, "  ")).ok);
  });
});
