// Day 1 (M5) database check. Run with: npm run db:check
// Connects with DATABASE_URL (the same pooled connection the app uses) and checks
// the seed data and the database rules. It changes nothing: every insert it tries
// is one that the database must refuse; if one is wrongly accepted, it is removed.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const SEED_PASSWORD = process.env.SEED_PASSWORD ?? "ChangeMe@123";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

// Runs an insert that must fail with a unique-constraint error (Prisma code P2002).
async function mustBeRefused<T>(name: string, insert: () => Promise<T>, cleanup: (row: T) => Promise<unknown>) {
  try {
    const row = await insert();
    await cleanup(row); // the database accepted it: remove it and report
    check(name, false, "duplicate was accepted");
  } catch (e) {
    const code = (e as { code?: string }).code;
    check(name, code === "P2002", code ?? (e as Error).message);
  }
}

async function main() {
  // ---- connection ----
  await prisma.$queryRaw`SELECT 1`;
  check("Connects with DATABASE_URL (pooler, port 6543)", true);

  // ---- users ----
  const users = await prisma.user.findMany({ orderBy: { user_id: "asc" } });
  const byName = Object.fromEntries(users.map((u) => [u.username, u]));
  check("3 demo users exist", ["admin", "manager", "advertiser"].every((n) => byName[n]));
  check("Roles are ADMIN / CM / ADVERTISER",
    byName.admin?.role === "ADMIN" && byName.manager?.role === "CM" && byName.advertiser?.role === "ADVERTISER");
  check("Admin has no company, others do",
    byName.admin?.company_id === null && byName.manager?.company_id != null && byName.advertiser?.company_id != null);
  check("Passwords are stored as bcrypt hashes, not plain text (SEC-2)",
    users.every((u) => u.password_hash.startsWith("$2") && u.password_hash !== SEED_PASSWORD));
  check("Seed password matches the stored hash",
    byName.admin ? await bcrypt.compare(SEED_PASSWORD, byName.admin.password_hash) : false);
  // Only the 3 demo users: other users may be deactivated, deleted or locked on purpose (M6)
  const demo = ["admin", "manager", "advertiser"].map((n) => byName[n]).filter(Boolean);
  check("Demo users are ACTIVE and not locked",
    demo.length === 3 && demo.every((u) => u.status === "ACTIVE" && (u.locked_until === null || u.locked_until < new Date())));

  // ---- venues and policy ----
  const hospital = await prisma.venue.findFirst({
    where: { type: "hospital" },
    include: { policies: true, default_playlist: { orderBy: { position: "asc" }, include: { ad: true } } },
  });
  const banned = hospital?.policies.filter((p) => p.rule === "BAN").map((p) => p.category).sort() ?? [];
  check("Hospital bans fast_food and energy_drink", banned.join(",") === "energy_drink,fast_food", banned.join(","));
  check("Hospital default playlist has no banned ad",
    !!hospital && hospital.default_playlist.length > 0 &&
      hospital.default_playlist.every((i) => !banned.includes(i.ad.category)));
  check("Default playlist positions are 1, 2, 3 ...",
    !!hospital && hospital.default_playlist.every((i, idx) => i.position === idx + 1));

  // ---- display nodes ----
  const nodes = await prisma.displayNode.findMany({ include: { camera_zone: true } });
  check("Display nodes N-01 and N-02 exist", ["N-01", "N-02"].every((id) => nodes.some((n) => n.node_id === id)));
  // Admins may change a zone in the portal (M7), so only the allowed ranges are checked
  check("Every node has a camera zone (closeness 0.5-5, max family 2-10)",
    nodes.every((n) => n.camera_zone &&
      Number(n.camera_zone.closeness_threshold) >= 0.5 && Number(n.camera_zone.closeness_threshold) <= 5 &&
      n.camera_zone.max_family_size >= 2 && n.camera_zone.max_family_size <= 10));
  check("Node API keys are hashed", nodes.every((n) => n.api_key_hash.startsWith("$2")));

  // ---- ads ----
  const ads = await prisma.ad.findMany();
  // Campaign Managers upload more ads (M8), so the 8 seed ads must be there, not exactly 8 ads
  const seedTitles = ["ToyLand 50% Off", "Fruity Juice Box", "PixelPlay Gaming Zone", "Stride Sneakers",
    "Easy Home Loans", "Fun Park Family Pass", "Mega Burger Deal", "Volt Energy Drink"];
  const missingSeed = seedTitles.filter((t) => !ads.some((a) => a.title === t));
  check("The 8 sample ads exist", missingSeed.length === 0, missingSeed.join(", ") || `${ads.length} ads in total`);
  check("importance_weight is between 1 and 10", ads.every((a) => a.importance_weight >= 1 && a.importance_weight <= 10));
  check("Every target tag is used (CHILD, TEEN, ADULT, FAMILY)",
    ["CHILD", "TEEN", "ADULT", "FAMILY"].every((t) => ads.some((a) => a.target_tag === t)));

  // ---- database rules (each insert must be refused) ----
  const admin = byName.admin;
  if (admin) {
    await mustBeRefused("Duplicate username is refused",
      () => prisma.user.create({ data: { username: "admin", email: "other@demo.local", password_hash: "x", role: "CM" } }),
      (row) => prisma.user.delete({ where: { user_id: row.user_id } }));
    await mustBeRefused("Duplicate email is refused",
      () => prisma.user.create({ data: { username: "someone_new", email: admin.email, password_hash: "x", role: "CM" } }),
      (row) => prisma.user.delete({ where: { user_id: row.user_id } }));
  }
  if (nodes[0]) {
    await mustBeRefused("Duplicate node ID is refused (FR-2.3)",
      () => prisma.displayNode.create({
        data: { node_id: nodes[0].node_id, venue_id: nodes[0].venue_id, name: "dup", api_key_hash: "x" } }),
      (row) => prisma.displayNode.delete({ where: { node_id: row.node_id } }));
  }
  if (hospital) {
    await mustBeRefused("Two rules for the same category in one venue are refused",
      () => prisma.venuePolicy.create({ data: { venue_id: hospital.venue_id, category: "fast_food", rule: "ALLOW" } }),
      (row) => prisma.venuePolicy.delete({ where: { policy_id: row.policy_id } }));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error("Could not run the check:", (e as Error)?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
