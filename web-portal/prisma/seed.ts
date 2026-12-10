// Demo data for development and the 30% demo.
// Run with: npx prisma db seed
// Safe to run more than once: existing rows are found and reused, not duplicated.
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, TargetTag } from "../src/generated/prisma/client";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }),
});

const SEED_PASSWORD = process.env.SEED_PASSWORD ?? "ChangeMe@123";
const NODE_DEV_KEY = "node-dev-key"; // edge-client/config.json api_key for local testing

async function main() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);

  // ---- company ----
  const company =
    (await prisma.company.findFirst({ where: { name: "Demo Retail Group" } })) ??
    (await prisma.company.create({ data: { name: "Demo Retail Group" } }));

  // ---- one user per role ----
  const admin = await prisma.user.upsert({
    where: { username: "admin" },
    update: {},
    create: {
      username: "admin",
      email: "admin@demo.local",
      password_hash: passwordHash,
      role: "ADMIN",
      company_id: null, // platform Administrator
    },
  });
  const cm = await prisma.user.upsert({
    where: { username: "manager" },
    update: {},
    create: {
      username: "manager",
      email: "manager@demo.local",
      password_hash: passwordHash,
      role: "CM",
      company_id: company.company_id,
    },
  });
  await prisma.user.upsert({
    where: { username: "advertiser" },
    update: {},
    create: {
      username: "advertiser",
      email: "advertiser@demo.local",
      password_hash: passwordHash,
      role: "ADVERTISER",
      company_id: company.company_id,
    },
  });

  // ---- venues ----
  const mall = await findOrCreateVenue(company.company_id, {
    name: "City Mall Food Court",
    type: "food_court",
    location: "Wah Cantt",
    base_slot_rate: 500,
  });
  const hospital = await findOrCreateVenue(company.company_id, {
    name: "Care Hospital Waiting Area",
    type: "hospital",
    location: "Wah Cantt",
    base_slot_rate: 300,
  });

  // ---- venue policy: the hospital bans two categories ----
  for (const category of ["fast_food", "energy_drink"]) {
    await prisma.venuePolicy.upsert({
      where: { venue_id_category: { venue_id: hospital.venue_id, category } },
      update: { rule: "BAN" },
      create: { venue_id: hospital.venue_id, category, rule: "BAN" },
    });
  }

  // ---- display nodes + camera zones ----
  const apiKeyHash = await bcrypt.hash(NODE_DEV_KEY, 10);
  for (const [node_id, venue_id, name] of [
    ["N-01", mall.venue_id, "Food court main screen"],
    ["N-02", hospital.venue_id, "Waiting area screen"],
  ] as const) {
    await prisma.displayNode.upsert({
      where: { node_id },
      update: {},
      create: {
        node_id,
        venue_id,
        name,
        api_key_hash: apiKeyHash,
        camera_zone: {
          create: {
            zone_area: { x: 0.1, y: 0.0, w: 0.8, h: 1.0 },
            closeness_threshold: 1.5,
            max_family_size: 6,
          },
        },
      },
    });
  }

  // ---- ad library + sample ads (one or more per target, two banned categories) ----
  const library =
    (await prisma.adLibrary.findFirst({
      where: { company_id: company.company_id, name: "Demo Library" },
    })) ??
    (await prisma.adLibrary.create({
      data: { company_id: company.company_id, manager_id: cm.user_id, name: "Demo Library" },
    }));

  const sampleAds: Array<{
    title: string;
    file: string;
    category: string;
    target_tag: TargetTag;
    importance_weight: number; // 1 (low) to 10 (high)
  }> = [
    { title: "ToyLand 50% Off", file: "toyland.mp4", category: "toys", target_tag: "CHILD", importance_weight: 8 },
    { title: "Fruity Juice Box", file: "fruity_juice.mp4", category: "beverages", target_tag: "CHILD", importance_weight: 4 },
    { title: "PixelPlay Gaming Zone", file: "pixelplay.mp4", category: "gaming", target_tag: "TEEN", importance_weight: 8 },
    { title: "Stride Sneakers", file: "stride_sneakers.mp4", category: "fashion", target_tag: "TEEN", importance_weight: 6 },
    { title: "Easy Home Loans", file: "easy_loans.mp4", category: "banking", target_tag: "ADULT", importance_weight: 10 },
    { title: "Fun Park Family Pass", file: "fun_park.mp4", category: "entertainment", target_tag: "FAMILY", importance_weight: 8 },
    { title: "Mega Burger Deal", file: "mega_burger.mp4", category: "fast_food", target_tag: "FAMILY", importance_weight: 6 },
    { title: "Volt Energy Drink", file: "volt_energy.mp4", category: "energy_drink", target_tag: "TEEN", importance_weight: 4 },
  ];

  const adIds: Record<string, number> = {};
  for (const a of sampleAds) {
    const existing = await prisma.ad.findFirst({ where: { library_id: library.library_id, title: a.title } });
    const ad = existing
      ? await prisma.ad.update({
          where: { ad_id: existing.ad_id },
          data: { importance_weight: a.importance_weight }, // keep weights in step with this file
        })
      : await prisma.ad.create({
        data: {
          library_id: library.library_id,
          title: a.title,
          file_path: `ads_cache/${a.file}`,
          duration_sec: 15,
          category: a.category,
          target_tag: a.target_tag,
          importance_weight: a.importance_weight,
        },
      });
    adIds[a.title] = ad.ad_id;
  }

  // ---- default playlists (FR-2.7); the hospital one has no banned ads ----
  await setDefaultPlaylist(mall.venue_id, [adIds["Fun Park Family Pass"], adIds["Mega Burger Deal"], adIds["ToyLand 50% Off"]]);
  await setDefaultPlaylist(hospital.venue_id, [adIds["Easy Home Loans"], adIds["Fun Park Family Pass"]]);

  await prisma.auditLog.create({
    data: { user_id: admin.user_id, action: "SEED", details: "Demo data loaded" },
  });

  console.log("Seed complete.");
  console.log(`Users: admin / manager / advertiser, password: ${SEED_PASSWORD}`);
  console.log(`Nodes: N-01, N-02, api_key: ${NODE_DEV_KEY}`);
}

async function findOrCreateVenue(
  company_id: number,
  v: { name: string; type: string; location: string; base_slot_rate: number },
) {
  return (
    (await prisma.venue.findFirst({ where: { company_id, name: v.name } })) ??
    (await prisma.venue.create({ data: { company_id, ...v } }))
  );
}

async function setDefaultPlaylist(venue_id: number, ad_ids: number[]) {
  for (const [i, ad_id] of ad_ids.entries()) {
    await prisma.defaultPlaylistItem.upsert({
      where: { venue_id_position: { venue_id, position: i + 1 } },
      update: { ad_id },
      create: { venue_id, ad_id, position: i + 1 },
    });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
