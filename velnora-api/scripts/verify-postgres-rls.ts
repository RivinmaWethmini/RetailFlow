import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

/**
 * Self-contained PostgreSQL 16 verification runner.
 * Spins up a real, local PostgreSQL 16 instance on an ephemeral port (5439),
 * applies init-roles.sql (creating restricted NOBYPASSRLS role `velnora_app`),
 * runs `prisma migrate deploy`, verifies migration reproducibility (second deploy is a no-op),
 * runs deterministic `prisma/seed.ts`, and executes live RLS tenant-isolation integration tests
 * + live `/api/v1/health/ready` DB connectivity verification.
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
      DATABASE_URL: `postgresql://velnora_app:velnora_app_local_dev@127.0.0.1:${port}/velnora?schema=public`,
      DIRECT_DATABASE_URL: `postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:${port}/velnora?schema=public`,
    };

    console.log("\n=== 1. Running Prisma migrations (prisma migrate deploy) ===");
    execSync("npx prisma migrate deploy", { stdio: "inherit", env });

    console.log("\n=== 2. Verifying migration reproducibility (idempotent re-run) ===");
    execSync("npx prisma migrate deploy", { stdio: "inherit", env });

    console.log("\n=== 3. Seeding deterministic 2-tenant dataset (twice for idempotency) ===");
    execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env });
    execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env });

    console.log("\n=== 4. Running live PostgreSQL RLS tenant-isolation & readiness integration tests ===");
    execSync("npx jest --config jest.config.cjs --runInBand test/tenant-isolation.integration-spec.ts", {
      stdio: "inherit",
      env,
    });
  } finally {
    await pg.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("PostgreSQL integration verification failed:", err);
  process.exit(1);
});
