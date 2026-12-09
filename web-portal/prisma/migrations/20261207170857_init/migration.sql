-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'CM', 'ADVERTISER');

-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('ACTIVE', 'DEACTIVATED', 'DELETED');

-- CreateEnum
CREATE TYPE "PolicyRule" AS ENUM ('ALLOW', 'BAN');

-- CreateEnum
CREATE TYPE "NodeStatus" AS ENUM ('ONLINE', 'OFFLINE', 'DEGRADED');

-- CreateEnum
CREATE TYPE "TargetTag" AS ENUM ('CHILD', 'TEEN', 'ADULT', 'FAMILY');

-- CreateTable
CREATE TABLE "company" (
    "company_id" SERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "company_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "user" (
    "user_id" SERIAL NOT NULL,
    "company_id" INTEGER,
    "username" VARCHAR(60) NOT NULL,
    "password_hash" VARCHAR(100) NOT NULL,
    "email" VARCHAR(120) NOT NULL,
    "role" "Role" NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),

    CONSTRAINT "user_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "log_id" SERIAL NOT NULL,
    "user_id" INTEGER,
    "action" VARCHAR(60) NOT NULL,
    "details" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("log_id")
);

-- CreateTable
CREATE TABLE "venue" (
    "venue_id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "location" VARCHAR(200) NOT NULL,
    "base_slot_rate" DECIMAL(10,2),
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "venue_pkey" PRIMARY KEY ("venue_id")
);

-- CreateTable
CREATE TABLE "venue_policy" (
    "policy_id" SERIAL NOT NULL,
    "venue_id" INTEGER NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "rule" "PolicyRule" NOT NULL,

    CONSTRAINT "venue_policy_pkey" PRIMARY KEY ("policy_id")
);

-- CreateTable
CREATE TABLE "default_playlist_item" (
    "item_id" SERIAL NOT NULL,
    "venue_id" INTEGER NOT NULL,
    "ad_id" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "default_playlist_item_pkey" PRIMARY KEY ("item_id")
);

-- CreateTable
CREATE TABLE "display_node" (
    "node_id" VARCHAR(20) NOT NULL,
    "venue_id" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "api_key_hash" VARCHAR(100) NOT NULL,
    "status" "NodeStatus" NOT NULL DEFAULT 'OFFLINE',
    "last_sync_time" TIMESTAMP(3),

    CONSTRAINT "display_node_pkey" PRIMARY KEY ("node_id")
);

-- CreateTable
CREATE TABLE "camera_zone" (
    "zone_id" SERIAL NOT NULL,
    "node_id" VARCHAR(20) NOT NULL,
    "zone_area" JSONB NOT NULL,
    "closeness_threshold" DECIMAL(4,2) NOT NULL DEFAULT 1.5,
    "max_family_size" INTEGER NOT NULL DEFAULT 6,

    CONSTRAINT "camera_zone_pkey" PRIMARY KEY ("zone_id")
);

-- CreateTable
CREATE TABLE "ad_library" (
    "library_id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "manager_id" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "ad_library_pkey" PRIMARY KEY ("library_id")
);

-- CreateTable
CREATE TABLE "ad" (
    "ad_id" SERIAL NOT NULL,
    "library_id" INTEGER NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "file_path" VARCHAR(300) NOT NULL,
    "duration_sec" INTEGER NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "target_tag" "TargetTag" NOT NULL,
    "importance_weight" INTEGER NOT NULL DEFAULT 3,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "ad_pkey" PRIMARY KEY ("ad_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_username_key" ON "user"("username");

-- CreateIndex
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");

-- CreateIndex
CREATE INDEX "user_company_id_idx" ON "user"("company_id");

-- CreateIndex
CREATE INDEX "audit_log_user_id_idx" ON "audit_log"("user_id");

-- CreateIndex
CREATE INDEX "audit_log_created_at_idx" ON "audit_log"("created_at");

-- CreateIndex
CREATE INDEX "venue_company_id_idx" ON "venue"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "venue_policy_venue_id_category_key" ON "venue_policy"("venue_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "default_playlist_item_venue_id_position_key" ON "default_playlist_item"("venue_id", "position");

-- CreateIndex
CREATE INDEX "display_node_venue_id_idx" ON "display_node"("venue_id");

-- CreateIndex
CREATE UNIQUE INDEX "camera_zone_node_id_key" ON "camera_zone"("node_id");

-- CreateIndex
CREATE INDEX "ad_library_company_id_idx" ON "ad_library"("company_id");

-- CreateIndex
CREATE INDEX "ad_library_id_idx" ON "ad"("library_id");

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("company_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue" ADD CONSTRAINT "venue_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_policy" ADD CONSTRAINT "venue_policy_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venue"("venue_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "default_playlist_item" ADD CONSTRAINT "default_playlist_item_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venue"("venue_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "default_playlist_item" ADD CONSTRAINT "default_playlist_item_ad_id_fkey" FOREIGN KEY ("ad_id") REFERENCES "ad"("ad_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "display_node" ADD CONSTRAINT "display_node_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venue"("venue_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "camera_zone" ADD CONSTRAINT "camera_zone_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "display_node"("node_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_library" ADD CONSTRAINT "ad_library_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "company"("company_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad_library" ADD CONSTRAINT "ad_library_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ad" ADD CONSTRAINT "ad_library_id_fkey" FOREIGN KEY ("library_id") REFERENCES "ad_library"("library_id") ON DELETE RESTRICT ON UPDATE CASCADE;
