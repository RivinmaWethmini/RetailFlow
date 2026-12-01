import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

/**
 * Self-contained live PostgreSQL verification runner for Phase 3.1 + 3.2:
 *  1. Boots a real local PostgreSQL instance on port 5439.
 *  2. Creates the restricted NOBYPASSRLS runtime role `velnora_app` (init-roles.sql).
 *  3. Applies ALL Prisma migrations (3.1 + 3.2) and verifies idempotent re-run.
 *  4. Runs deterministic 2-tenant seed twice (idempotency check).
 *  5. Executes ALL live PostgreSQL integration suites:
 *       - test/tenant-isolation.integration-spec.ts (RLS, composite FKs, pooling)
 *       - test/auth-rbac.integration-spec.ts (Auth, CSRF, Rotation, Replay, RBAC, Immutability)
 */
async function main() {
  const port = 5439;
  const dataDir = path.join(process.cwd(), ".pg-test-data");
  fs.rmSync(dataDir, { recursive: true, force: true });

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "velnora_owner",
    password: "velnora_owner_local_dev",
    port,
    persistent: false,
  });

  await pg.initialise();
  await pg.start();

  try {
    await pg.createDatabase("velnora");

    console.log("\n=== 0. Verifying Phase 3.1 -> Phase 3.2 upgrade migration on existing data ===");
    await pg.createDatabase("velnora_upgrade_check");
    const upgradeClient = pg.getPgClient("velnora_upgrade_check");
    await upgradeClient.connect();
    try {
      const initSql = fs
        .readFileSync(path.join(process.cwd(), "docker", "postgres", "init-roles.sql"), "utf8")
        .replace(/ON DATABASE velnora/g, "ON DATABASE velnora_upgrade_check");
      const m31 = fs.readFileSync(
        path.join(process.cwd(), "prisma", "migrations", "20261129000000_init_foundation_rls", "migration.sql"),
        "utf8",
      );
      const m32 = fs.readFileSync(
        path.join(process.cwd(), "prisma", "migrations", "20261129040000_phase_3_2_auth_rbac", "migration.sql"),
        "utf8",
      );
      const m33 = fs.readFileSync(
        path.join(
          process.cwd(),
          "prisma",
          "migrations",
          "20261129130000_phase_3_3_catalog_inventory_suppliers",
          "migration.sql",
        ),
        "utf8",
      );
      const m34 = fs.readFileSync(
        path.join(
          process.cwd(),
          "prisma",
          "migrations",
          "20261129160000_phase_3_4_pos_sales_media",
          "migration.sql",
        ),
        "utf8",
      );
      const m35a = fs.readFileSync(
        path.join(
          process.cwd(),
          "prisma",
          "migrations",
          "20261201140000_phase_3_5a_crm_online_orders",
          "migration.sql",
        ),
        "utf8",
      );
      const m35b = fs.readFileSync(
        path.join(
          process.cwd(),
          "prisma",
          "migrations",
          "20261201150000_phase_3_5b_packing_shipping_tracking",
          "migration.sql",
        ),
        "utf8",
      );
      const m35c = fs.readFileSync(
        path.join(
          process.cwd(),
          "prisma",
          "migrations",
          "20261201160000_phase_3_5c_operations_cod_finance",
          "migration.sql",
        ),
        "utf8",
      );
      const m36 = fs.readFileSync(
        path.join(
          process.cwd(),
          "prisma",
          "migrations",
          "20261201180000_phase_3_6_analytics_indexes",
          "migration.sql",
        ),
        "utf8",
      );
      await upgradeClient.query(initSql);
      await upgradeClient.query(m31);
      // Seed pre-existing Phase 3.1 tenant & user records before applying Phase 3.2 - 3.6 migrations
      await upgradeClient.query(`
        INSERT INTO tenants (id, slug, name, currency, locale, status, created_at, updated_at)
        VALUES ('99999999-9999-4999-8999-999999999991', 'legacy-shop', 'Legacy Phase 3.1 Shop', 'LKR', 'en-LK', 'ACTIVE', NOW(), NOW());
        INSERT INTO users (id, email, password_hash, full_name, status, created_at, updated_at)
        VALUES ('99999999-9999-4999-8999-999999999992', 'legacy@shop.example', '$argon2id$v=19$m=19456,t=2,p=1$placeholder', 'Legacy Owner', 'ACTIVE', NOW(), NOW());
      `);
      await upgradeClient.query(m32);
      await upgradeClient.query(m33);
      await upgradeClient.query(m34);
      await upgradeClient.query(m35a);
      await upgradeClient.query(m35b);
      await upgradeClient.query(m35c);
      await upgradeClient.query(m36);
      const tRow = await upgradeClient.query(
        `SELECT slug, category, country, timezone, tax_rate, invoice_prefix FROM tenants WHERE id = '99999999-9999-4999-8999-999999999991'`,
      );
      const uRow = await upgradeClient.query(
        `SELECT email, token_version FROM users WHERE id = '99999999-9999-4999-8999-999999999992'`,
      );
      const locRow = await upgradeClient.query(
        `SELECT code, name, is_default FROM inventory_locations WHERE tenant_id = '99999999-9999-4999-8999-999999999991'`,
      );
      const regRow = await upgradeClient.query(
        `SELECT code, name FROM cash_registers WHERE tenant_id = '99999999-9999-4999-8999-999999999991'`,
      );
      if (
        tRow.rows[0]?.category !== "retail" ||
        tRow.rows[0]?.invoice_prefix !== "INV" ||
        uRow.rows[0]?.token_version !== 1 ||
        locRow.rows[0]?.code !== "MAIN" ||
        regRow.rows[0]?.code !== "REG-01"
      ) {
        throw new Error("Phase 3.1 -> 3.4 upgrade migration did not preserve rows or backfill default location/register");
      }
      console.log("Phase 3.1 -> 3.2 -> 3.3 -> 3.4 upgrade migration preserved rows & backfilled Main Store + Main Counter.");
    } finally {
      await upgradeClient.end();
    }
    const client = pg.getPgClient("velnora");
    await client.connect();
    try {
      const initSql = fs.readFileSync(path.join(process.cwd(), "docker", "postgres", "init-roles.sql"), "utf8");
      await client.query(initSql);
    } finally {
      await client.end();
    }

    const env = {
      ...process.env,
      DATABASE_URL: `postgresql://velnora_app:velnora_app_local_dev@127.0.0.1:${port}/velnora?schema=public&connection_limit=5`,
      DIRECT_DATABASE_URL: `postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:${port}/velnora?schema=public`,
      JWT_ACCESS_SECRET: "integration_test_jwt_secret_key_at_least_32_chars",
    };

    console.log("\n=== 1. Running Prisma migrations (Phase 3.1 + 3.2) ===");
    execSync("npx prisma migrate deploy", { stdio: "inherit", env });

    console.log("\n=== 2. Verifying migration reproducibility (idempotent re-run) ===");
    execSync("npx prisma migrate deploy", { stdio: "inherit", env });

    console.log("\n=== 3. Seeding deterministic 2-tenant dataset (twice for idempotency) ===");
    execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env });
    execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env });

    console.log("\n=== 4. Running ALL 8 live PostgreSQL RLS + Phase 3.2-3.6 integration suites ===");
    execSync(
      "npx jest --config jest.config.cjs --runInBand test/tenant-isolation.integration-spec.ts test/auth-rbac.integration-spec.ts test/catalog-inventory.integration-spec.ts test/pos-sales-media.integration-spec.ts test/crm-online-orders.integration-spec.ts test/delivery-tracking.integration-spec.ts test/operations-cod-finance.integration-spec.ts test/analytics-intelligence.integration-spec.ts",
      { stdio: "inherit", env },
    );
  } finally {
    await pg.stop();
    try {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
    } catch {
      // Windows handle release delay
    }
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("PostgreSQL integration verification failed:", err);
  process.exit(1);
});
