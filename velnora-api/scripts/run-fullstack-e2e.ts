import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

async function waitForUrl(url: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

/**
 * Full-stack Playwright verification harness:
 *  1. Starts live local PostgreSQL on port 5439 + runs init-roles, migrations (3.1 + 3.2), and seed.
 *  2. Starts compiled NestJS `velnora-api` on port 4000 connected to that live PostgreSQL.
 *  3. Runs the complete Playwright suite (7 viewports + Demo Sandbox + Live Auth/RBAC/Settings E2E + screenshots)
 *     in `../retailflow`.
 */
async function main() {
  const pgPort = 5439;
  const dataDir = path.join(process.cwd(), ".pg-e2e-data");
  fs.rmSync(dataDir, { recursive: true, force: true });

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "velnora_owner",
    password: "velnora_owner_local_dev",
    port: pgPort,
    persistent: false,
  });

  await pg.initialise();
  await pg.start();

  let apiProc: ReturnType<typeof spawn> | null = null;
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

    const dbEnv = {
      ...process.env,
      NODE_ENV: "development",
      PORT: "4000",
      DATABASE_URL: `postgresql://velnora_app:velnora_app_local_dev@127.0.0.1:${pgPort}/velnora?schema=public&connection_limit=5`,
      DIRECT_DATABASE_URL: `postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:${pgPort}/velnora?schema=public`,
      CORS_ORIGINS: "http://127.0.0.1:3000,http://localhost:3000",
      JWT_ACCESS_SECRET: "fullstack_playwright_jwt_secret_key_at_least_32_chars",
      COOKIE_SECURE: "false",
      RATE_LIMIT_MAX: "500",
      AUTH_RATE_LIMIT_MAX: "500",
    };

    execSync("npx prisma migrate deploy", { stdio: "inherit", env: dbEnv });
    execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env: dbEnv });

    apiProc = spawn(process.execPath, ["--max-old-space-size=256", "dist/main.js"], {
      cwd: process.cwd(),
      env: dbEnv,
      stdio: "inherit",
    });

    await waitForUrl("http://127.0.0.1:4000/api/v1/health/ready", 90_000);
    console.log("Velnora API ready on http://localhost:4000 — starting Playwright suite...");

    const webDir = path.resolve(process.cwd(), "..", "retailflow");
    execSync("npx playwright test", {
      cwd: webDir,
      stdio: "inherit",
      env: { ...process.env, NEXT_PUBLIC_API_URL: "http://localhost:4000/api/v1" },
    });

    // Capture actual OS process RSS, Peak RSS, CPU & PostgreSQL connection metrics before shutdown
    try {
      const apiPid = apiProc.pid;
      const metricsClient = pg.getPgClient("velnora");
      await metricsClient.connect();
      const pgStats = await metricsClient.query(
        "SELECT count(*)::int AS total_conns, count(*) FILTER (WHERE usename = 'velnora_app')::int AS app_conns FROM pg_stat_activity WHERE datname = 'velnora'",
      );
      await metricsClient.end();
      const psCmd = `Get-Process -Id ${apiPid} -ErrorAction SilentlyContinue | Select-Object Id, @{N='RssMB';E={[math]::Round($_.WorkingSet64/1MB,1)}}, @{N='PeakRssMB';E={[math]::Round($_.PeakWorkingSet64/1MB,1)}}, @{N='CpuSec';E={[math]::Round($_.CPU,2)}} | ConvertTo-Json -Compress`;
      const apiMemJson = execSync(`powershell -NoProfile -Command "${psCmd}"`, { encoding: "utf8" }).trim();
      const pgPsCmd = `Get-Process -Name postgres -ErrorAction SilentlyContinue | Measure-Object WorkingSet64, PeakWorkingSet64, CPU -Sum | Select-Object Property, @{N='Sum';E={[math]::Round($_.Sum,2)}} | ConvertTo-Json -Compress`;
      const pgMemJson = execSync(`powershell -NoProfile -Command "${pgPsCmd}"`, { encoding: "utf8" }).trim();
      console.log("\n=== Runtime Telemetry (Actual OS Process & PostgreSQL Metrics) ===");
      console.log("API Process (velnora-api):", apiMemJson);
      console.log("PostgreSQL Connections:", JSON.stringify(pgStats.rows[0]));
      console.log("PostgreSQL Processes (bytes/sec):", pgMemJson);
    } catch (metricErr) {
      console.warn("Telemetry capture warning:", metricErr);
    }
  } finally {
    if (apiProc && !apiProc.killed) {
      apiProc.kill("SIGTERM");
    }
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
  console.error("Full-stack Playwright E2E failed:", err);
  process.exit(1);
});
