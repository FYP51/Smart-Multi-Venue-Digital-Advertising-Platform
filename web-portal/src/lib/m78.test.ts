// M7 + M8 tests: run with  npm run test:m78
// They use the database in .env, create their own company, users, venues, nodes and
// ads (names start with "t78_"), and remove everything they created at the end.
// Uploaded videos go to a temporary folder, never to web-portal/storage/.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { unzipSync, zipSync } from "fflate";
import { prisma } from "@/lib/prisma";
import * as venues from "@/lib/venues";
import * as nodes from "@/lib/nodes";
import * as ads from "@/lib/ads";
import { checkVideoFile, mp4DurationSec } from "@/lib/ad-files";
import { menuFor } from "@/lib/menu";

// storage and the size limit read these when they are called, so setting them here is enough
const STORE = mkdtempSync(path.join(tmpdir(), "t78-store-"));
process.env.STORAGE_DRIVER = "local";
process.env.STORAGE_LOCAL_DIR = STORE;
process.env.MAX_UPLOAD_MB = "1";


const P = `t78_${Date.now().toString(36)}_`;
let companyId: number, otherCompanyId: number, adminId: number, cmId: number, otherCmId: number;
const cm = () => ({ userId: cmId, companyId, role: "CM" });
const otherCm = () => ({ userId: otherCmId, companyId: otherCompanyId, role: "CM" });

/** A tiny but valid MP4 header: ftyp + moov/mvhd with the given length (no real frames needed). */
function fakeMp4(seconds: number, version: 0 | 1 = 0): Uint8Array {
  const box = (type: string, body: number[]) => {
    const size = 8 + body.length;
    return [(size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...[...type].map((c) => c.charCodeAt(0)), ...body];
  };
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const u64 = (n: number) => [...u32(Math.floor(n / 2 ** 32)), ...u32(n >>> 0)];
  const ftyp = box("ftyp", [..."isom"].map((c) => c.charCodeAt(0)).concat(u32(512)));
  const mvhd = version === 0
    ? box("mvhd", [0, 0, 0, 0, ...u32(0), ...u32(0), ...u32(1000), ...u32(seconds * 1000), ...new Array(80).fill(0)])
    : box("mvhd", [1, 0, 0, 0, ...u64(0), ...u64(0), ...u32(600), ...u64(seconds * 600), ...new Array(80).fill(0)]);
  return new Uint8Array([...ftyp, ...box("free", [1, 2, 3]), ...box("moov", mvhd)]);
}
const mp4File = (seconds = 15) => ({ name: "clip.mp4", type: "video/mp4", bytes: fakeMp4(seconds) });
const adForm = (over: Partial<Record<string, string>> = {}) => ({
  title: `${P}Ad`, category: "toys", targetTag: "CHILD", importance: "7", ...over,
});
const venueForm = (over: Partial<Record<string, string>> = {}) => ({
  name: `${P}Mall`, type: "mall", location: "Wah Cantt", companyId: String(companyId), baseSlotRate: "", ...over,
});
const nodeForm = (venueId: number, over: Partial<Record<string, string>> = {}) => ({
  nodeId: "", name: `${P}Screen`, venueId: String(venueId), ...nodes.DEFAULT_ZONE, ...over,
});
const nodeIdFor = (s: string) => `T${Date.now().toString(36).slice(-5)}${s}`.toUpperCase().slice(0, 20);

async function makeUser(name: string, role: "ADMIN" | "CM", company: number | null) {
  return (await prisma.user.create({
    data: { username: P + name, email: `${P}${name}@test.local`, password_hash: await bcrypt.hash("x", 4), role, company_id: company },
  })).user_id;
}

before(async () => {
  companyId = (await prisma.company.create({ data: { name: `${P}Company` } })).company_id;
  otherCompanyId = (await prisma.company.create({ data: { name: `${P}Other` } })).company_id;
  adminId = await makeUser("admin", "ADMIN", null);
  cmId = await makeUser("cm", "CM", companyId);
  otherCmId = await makeUser("cm2", "CM", otherCompanyId);
});

after(async () => {
  const companies = [companyId, otherCompanyId];
  const venueIds = (await prisma.venue.findMany({ where: { company_id: { in: companies } } })).map((v) => v.venue_id);
  await prisma.defaultPlaylistItem.deleteMany({ where: { venue_id: { in: venueIds } } });
  await prisma.displayNode.deleteMany({ where: { venue_id: { in: venueIds } } });
  await prisma.venue.deleteMany({ where: { venue_id: { in: venueIds } } });
  await prisma.ad.deleteMany({ where: { library: { company_id: { in: companies } } } });
  await prisma.adLibrary.deleteMany({ where: { company_id: { in: companies } } });
  const users = [adminId, cmId, otherCmId];
  await prisma.auditLog.deleteMany({ where: { user_id: { in: users } } });
  await prisma.user.deleteMany({ where: { user_id: { in: users } } });
  await prisma.company.deleteMany({ where: { company_id: { in: companies } } });
  await prisma.$disconnect();
  rmSync(STORE, { recursive: true, force: true });
});

async function newVenue(name: string, company = companyId) {
  const r = await venues.createVenue(adminId, venueForm({ name: P + name, companyId: String(company) }));
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.value;
}
async function newAd(over: Partial<Record<string, string>> = {}, actor = cm()) {
  const r = await ads.createAd(actor, adForm(over), mp4File());
  assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
  return r.value;
}

// =========================================================== M7 venues
describe("UC-03 venues (FR-2.1)", () => {
  test("required fields and a known type are checked", () => {
    const e = venues.validateVenueInput({ name: " ", type: "castle", location: "", companyId: "", baseSlotRate: "-3" });
    assert.deepEqual(Object.keys(e).sort(), ["baseSlotRate", "companyId", "location", "name", "type"]);
  });

  test("a venue is created, edited and audited", async () => {
    const id = await newVenue("Centaurus");
    const r = await venues.updateVenue(adminId, id, venueForm({ name: `${P}Centaurus Mall`, baseSlotRate: "250" }));
    assert.ok(r.ok);
    const v = await prisma.venue.findUniqueOrThrow({ where: { venue_id: id } });
    assert.equal(v.name, `${P}Centaurus Mall`);
    assert.equal(Number(v.base_slot_rate), 250);
    assert.ok(await prisma.auditLog.findFirst({ where: { user_id: adminId, action: "VENUE_CREATED" } }));
  });

  test("UC-03 3a: the same name twice in one company is refused (any case), another company is fine", async () => {
    await newVenue("Dup");
    const r = await venues.createVenue(adminId, venueForm({ name: `${P}DUP` }));
    assert.ok(!r.ok && r.errors.name);
    assert.ok((await venues.createVenue(adminId, venueForm({ name: `${P}Dup`, companyId: String(otherCompanyId) }))).ok);
  });

  test("removing a venue with nodes deactivates it; without nodes it is soft-deleted", async () => {
    const withNode = await newVenue("HasNode");
    const n = await nodes.createNode(adminId, nodeForm(withNode, { nodeId: nodeIdFor("R") }));
    assert.ok(n.ok);
    const r1 = await venues.removeVenue(adminId, withNode);
    assert.ok(r1.ok && r1.message?.includes("deactivated"));
    assert.equal((await prisma.venue.findUniqueOrThrow({ where: { venue_id: withNode } })).status, "DEACTIVATED");

    const empty = await newVenue("Empty");
    assert.ok((await venues.removeVenue(adminId, empty)).ok);
    assert.equal((await prisma.venue.findUniqueOrThrow({ where: { venue_id: empty } })).status, "DELETED");
    assert.ok(!(await venues.listVenues()).some((v) => v.venueId === empty), "deleted venues are hidden");
    // the name can be used again after a soft delete
    assert.ok((await venues.createVenue(adminId, venueForm({ name: `${P}Empty` }))).ok);
  });
});

// =========================================================== M7 policy + default playlist
describe("UC-03a policy and default playlist (FR-2.2, FR-2.7)", () => {
  test("banned categories are saved; unknown ones are refused", async () => {
    const id = await newVenue("Policy");
    assert.ok((await venues.savePolicy(adminId, id, ["fast_food", "energy_drink", "fast_food"])).ok);
    assert.deepEqual((await venues.getPolicy(id))!.banned.sort(), ["energy_drink", "fast_food"]);
    assert.ok(!(await venues.savePolicy(adminId, id, ["weapons"])).ok);
    assert.ok((await venues.savePolicy(adminId, id, [])).ok);
    assert.deepEqual((await venues.getPolicy(id))!.banned, []);
  });

  test("the playlist keeps order, refuses banned, foreign and too many ads", async () => {
    const id = await newVenue("Playlist");
    const toy = await newAd({ title: `${P}Toy` });
    const burger = await newAd({ title: `${P}Burger`, category: "fast_food", targetTag: "FAMILY" });
    const foreign = await newAd({ title: `${P}Foreign` }, otherCm());
    assert.ok((await venues.saveDefaultPlaylist(adminId, id, [burger, toy])).ok);
    assert.deepEqual((await venues.getPolicy(id))!.playlist, [burger, toy]);

    assert.ok(!(await venues.saveDefaultPlaylist(adminId, id, [foreign])).ok, "other company's ad");
    assert.ok(!(await venues.saveDefaultPlaylist(adminId, id, Array.from({ length: 11 }, (_, i) => toy + i * 100000))).ok);

    // banning fast_food removes the burger from the playlist and renumbers it
    const r = await venues.savePolicy(adminId, id, ["fast_food"]);
    assert.ok(r.ok && r.message?.includes(`${P}Burger`));
    assert.deepEqual((await venues.getPolicy(id))!.playlist, [toy]);
    const rows = await prisma.defaultPlaylistItem.findMany({ where: { venue_id: id } });
    assert.deepEqual(rows.map((x) => x.position), [1]);
    assert.ok(!(await venues.saveDefaultPlaylist(adminId, id, [burger])).ok, "banned ad refused");
  });
});

// =========================================================== M7 nodes
describe("UC-04 display nodes and camera zone (FR-2.3, FR-2.4)", () => {
  test("validation: id format, zone inside the frame, closeness and family size ranges", () => {
    const bad = nodes.validateNodeInput(
      { nodeId: "a b", name: "", venueId: "", zoneX: "0.5", zoneY: "0", zoneW: "0.6", zoneH: "1", closeness: "9", maxFamilySize: "1" },
      "create",
    );
    assert.deepEqual(Object.keys(bad).sort(), ["closeness", "maxFamilySize", "name", "nodeId", "venueId", "zone"]);
    assert.deepEqual(nodes.validateNodeInput({ nodeId: "N-9", name: "x", venueId: "1", ...nodes.DEFAULT_ZONE }, "create"), {});
  });

  test("register: key shown once, only its hash stored, zone saved, duplicates refused", async () => {
    const venueId = await newVenue("Nodes");
    const nodeId = nodeIdFor("A");
    const r = await nodes.createNode(adminId, nodeForm(venueId, { nodeId: nodeId.toLowerCase(), zoneX: "0.2", zoneW: "0.6" }));
    assert.ok(r.ok);
    assert.equal(r.value.nodeId, nodeId, "ids are stored in capitals");
    const row = await prisma.displayNode.findUniqueOrThrow({ where: { node_id: nodeId }, include: { camera_zone: true } });
    assert.notEqual(row.api_key_hash, r.value.apiKey);
    assert.ok(await nodes.checkNodeKey(nodeId, r.value.apiKey));
    assert.deepEqual(row.camera_zone!.zone_area, { x: 0.2, y: 0, w: 0.6, h: 1 });

    const dup = await nodes.createNode(adminId, nodeForm(venueId, { nodeId }));
    assert.ok(!dup.ok && dup.errors.nodeId?.includes("already"));
  });

  test("edit zone, new key replaces the old one, remove deletes node and zone", async () => {
    const venueId = await newVenue("Nodes2");
    const nodeId = nodeIdFor("B");
    const r = await nodes.createNode(adminId, nodeForm(venueId, { nodeId }));
    assert.ok(r.ok);
    assert.ok((await nodes.updateNode(adminId, nodeId, nodeForm(venueId, { closeness: "2", maxFamilySize: "4" }))).ok);
    const edited = await nodes.getNodeForEdit(nodeId);
    assert.equal(edited!.closeness, "2");
    assert.equal(edited!.maxFamilySize, "4");

    const k = await nodes.regenerateNodeKey(adminId, nodeId);
    assert.ok(k.ok);
    assert.ok(!(await nodes.checkNodeKey(nodeId, r.value.apiKey)), "old key stops working");
    assert.ok(await nodes.checkNodeKey(nodeId, k.value));

    assert.ok((await nodes.removeNode(adminId, nodeId)).ok);
    assert.equal(await prisma.cameraZone.count({ where: { node_id: nodeId } }), 0);
  });

  test("a node cannot be put in a deactivated venue", async () => {
    const venueId = await newVenue("Off");
    await venues.setVenueActive(adminId, venueId, false);
    const r = await nodes.createNode(adminId, nodeForm(venueId, { nodeId: nodeIdFor("C") }));
    assert.ok(!r.ok && r.errors.venueId);
  });
});

// =========================================================== M8 upload checks
describe("SEC-8 upload checks and MP4 length", () => {
  test("only real MP4s under the size limit pass", () => {
    const good = fakeMp4(10);
    assert.equal(checkVideoFile("a.mp4", "video/mp4", good), null);
    assert.match(checkVideoFile("a.exe", "video/mp4", good)!, /\.mp4/);
    assert.match(checkVideoFile("a.mp4", "application/x-msdownload", good)!, /video\/mp4/);
    assert.match(checkVideoFile("a.mp4", "video/mp4", new TextEncoder().encode("MZ fake exe renamed to mp4"))!, /not a real MP4/);
    assert.match(checkVideoFile("a.mp4", "video/mp4", new Uint8Array(0))!, /empty/);
    const big = new Uint8Array(2 * 1024 * 1024);
    big.set(good);
    assert.match(checkVideoFile("a.mp4", "video/mp4", big)!, /larger than 1 MB/);
  });

  test("the length is read from mvhd (version 0 and 1), rounded up", () => {
    assert.equal(mp4DurationSec(fakeMp4(15)), 15);
    assert.equal(mp4DurationSec(fakeMp4(42, 1)), 42);
    assert.equal(mp4DurationSec(new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112])), null);
  });
});

// =========================================================== M8 ad library
describe("UC-05 ad library (FR-3.1, FR-3.2)", () => {
  test("upload stores the file and the tags; the length comes from the file", async () => {
    const id = await newAd({ title: `${P}Upload`, targetTag: "TEEN", category: "gaming", importance: "9" });
    const ad = await prisma.ad.findUniqueOrThrow({ where: { ad_id: id }, include: { library: true } });
    assert.equal(ad.duration_sec, 15);
    assert.equal(ad.target_tag, "TEEN");
    assert.equal(ad.importance_weight, 9);
    assert.equal(ad.library.company_id, companyId);
    assert.match(ad.file_path, new RegExp(`^uploads/${companyId}/[0-9a-f-]+\\.mp4$`));
    assert.deepEqual(await ads.readAdVideo(cm(), id), fakeMp4(15));
    assert.equal(await ads.readAdVideo(otherCm(), id), null, "other company cannot see it");
  });

  test("bad tags or file are refused and nothing is stored", async () => {
    const before = await prisma.ad.count();
    const r = await ads.createAd(cm(), adForm({ targetTag: "BABY", importance: "11", category: "" }),
      { name: "x.mp4", type: "video/mp4", bytes: new TextEncoder().encode("not a video") });
    assert.ok(!r.ok);
    assert.deepEqual(Object.keys(r.errors).sort(), ["category", "file", "importance", "targetTag"]);
    assert.equal(await prisma.ad.count(), before);
  });

  test("a CM without a company cannot upload", async () => {
    const r = await ads.createAd({ userId: cmId, companyId: null }, adForm(), mp4File());
    assert.ok(!r.ok && r.errors.form);
  });

  test("edit tags; a CM cannot edit another company's ad", async () => {
    const id = await newAd({ title: `${P}Edit` });
    assert.ok((await ads.updateAd(cm(), id, adForm({ title: `${P}Edited`, targetTag: "FAMILY", importance: "3" }))).ok);
    const ad = await prisma.ad.findUniqueOrThrow({ where: { ad_id: id } });
    assert.equal(ad.title, `${P}Edited`);
    assert.equal(ad.target_tag, "FAMILY");
    assert.ok(!(await ads.updateAd(otherCm(), id, adForm())).ok);
  });

  test("changing to a category banned where the ad is in the default playlist is refused", async () => {
    const venueId = await newVenue("EditClash");
    const id = await newAd({ title: `${P}Clash` });
    await venues.savePolicy(adminId, venueId, ["fast_food"]);
    await venues.saveDefaultPlaylist(adminId, venueId, [id]);
    const r = await ads.updateAd(cm(), id, adForm({ category: "fast_food" }));
    assert.ok(!r.ok && r.errors.category?.includes(`${P}EditClash`));
  });

  test("delete is soft and the ad leaves default playlists, which are renumbered", async () => {
    const venueId = await newVenue("DelAd");
    const a = await newAd({ title: `${P}A` });
    const b = await newAd({ title: `${P}B` });
    await venues.saveDefaultPlaylist(adminId, venueId, [a, b]);
    assert.ok((await ads.deleteAd(cm(), a)).ok);
    assert.equal((await prisma.ad.findUniqueOrThrow({ where: { ad_id: a } })).status, "DELETED");
    const rows = await prisma.defaultPlaylistItem.findMany({ where: { venue_id: venueId } });
    assert.deepEqual(rows.map((r) => [r.ad_id, r.position]), [[b, 1]]);
    assert.ok(!(await ads.listAds(cm())).some((x) => x.adId === a));
    assert.ok(!(await ads.deleteAd(cm(), a)).ok, "already deleted");
  });
});

// =========================================================== M8 export for edge
describe("Export for edge (docs/contracts.md 3 and 4)", () => {
  test("ads.json and policy.json follow the contract; videos are included", async () => {
    const venueId = await newVenue("Export");
    const toy = await newAd({ title: `${P}ExpToy`, importance: "8" });
    const drink = await newAd({ title: `${P}ExpDrink`, category: "energy_drink", targetTag: "TEEN" });
    const gone = await newAd({ title: `${P}ExpGone` });
    await ads.deleteAd(cm(), gone);
    await venues.savePolicy(adminId, venueId, ["energy_drink"]);
    await venues.saveDefaultPlaylist(adminId, venueId, [toy]);
    const nodeId = nodeIdFor("X");
    assert.ok((await nodes.createNode(adminId, nodeForm(venueId, { nodeId, closeness: "2", maxFamilySize: "5", zoneX: "0", zoneW: "1" }))).ok);

    const r = await ads.buildEdgeExport(cm(), venueId, nodeId);
    assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
    const dec = (k: string) => JSON.parse(new TextDecoder().decode(r.value.files[k]));
    const adsJson = dec("ads.json") as Array<Record<string, unknown>>;
    const policy = dec("policy.json");

    const mine = adsJson.filter((a) => String(a.title).startsWith(`${P}Exp`));
    assert.deepEqual(mine.map((a) => a.ad_id).sort(), [toy, drink].sort(), "deleted ads are not exported");
    assert.deepEqual(Object.keys(mine[0]).sort(), ["ad_id", "category", "duration_sec", "file", "importance_weight", "target_tag", "title"]);
    const toyJson = mine.find((a) => a.ad_id === toy)!;
    assert.equal(toyJson.file, `ads_cache/ad_${toy}.mp4`);
    assert.equal(toyJson.importance_weight, 8);
    assert.deepEqual(r.value.files[`ads_cache/ad_${toy}.mp4`], fakeMp4(15));

    assert.deepEqual(policy, {
      venue_id: venueId,
      banned_categories: ["energy_drink"],
      default_playlist: [toy],
      camera_zone: { zone_area: { x: 0, y: 0, w: 1, h: 1 }, closeness_threshold: 2, max_family_size: 5 },
    });
    // the files survive a real zip round trip
    const back = unzipSync(zipSync(r.value.files));
    assert.deepEqual(Object.keys(back).sort(), Object.keys(r.value.files).sort());
  });

  test("no node gives the default zone; other companies and wrong nodes are refused", async () => {
    const venueId = await newVenue("Export2");
    const r = await ads.buildEdgeExport(cm(), venueId);
    assert.ok(r.ok);
    const policy = JSON.parse(new TextDecoder().decode(r.value.files["policy.json"]));
    assert.deepEqual(policy.camera_zone.zone_area, { x: 0.1, y: 0, w: 0.8, h: 1 });
    assert.ok(!(await ads.buildEdgeExport(otherCm(), venueId)).ok, "other company's venue");
    assert.ok(!(await ads.buildEdgeExport(cm(), venueId, "NO-SUCH")).ok);
    assert.ok((await ads.buildEdgeExport({ userId: adminId, companyId: null, role: "ADMIN" }, venueId)).ok, "Admin may export any venue");
  });
});

// =========================================================== menus
describe("FR-1.2 menus", () => {
  test("M7 items are ready for the Admin, M8 items for the CM, not for the Advertiser", () => {
    const ready = (role: "ADMIN" | "CM" | "ADVERTISER") => menuFor(role).filter((m) => m.ready).map((m) => m.href);
    assert.ok(ready("ADMIN").includes("/admin/venues") && ready("ADMIN").includes("/admin/nodes"));
    assert.ok(ready("CM").includes("/ads") && ready("CM").includes("/ads/export"));
    assert.ok(!ready("ADVERTISER").some((h) => h.startsWith("/ads") || h.startsWith("/admin")));
  });
});
