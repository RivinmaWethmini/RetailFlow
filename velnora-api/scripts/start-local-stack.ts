import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

async function waitForUrl(url: string, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

/**
 * Starts the complete local Velnora stack (no Docker Desktop required):
 *  1. Persistent local PostgreSQL on port 5439 (.pg-dev-data) + migrations + idempotent seed.
 *  2. Low-RAM compiled NestJS API (velnora-api) on http://localhost:4000.
 *  3. Low-RAM Next.js production server (retailflow) on http://localhost:3000.
 */
async function main() {
  const pgPort = 5439;
  const dataDir = path.join(process.cwd(), ".pg-dev-data");
  const isFresh = !fs.existsSync(path.join(dataDir, "PG_VERSION"));

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "velnora_owner",
    password: "velnora_owner_local_dev",
    port: pgPort,
    persistent: true,
  });

  if (isFresh) {
    await pg.initialise();
  }
  await pg.start();

  if (isFresh) {
    await pg.createDatabase("velnora");
    const client = pg.getPgClient("velnora");
    await client.connect();
    try {
      const initSql = fs.readFileSync(path.join(process.cwd(), "docker", "postgres", "init-roles.sql"), "utf8");
      await client.query(initSql);
    } finally {
      await client.end();
    }
  }

  const dbEnv = {
    ...process.env,
    NODE_ENV: "development",
    PORT: "4000",
    DATABASE_URL: `postgresql://velnora_app:velnora_app_local_dev@127.0.0.1:${pgPort}/velnora?schema=public&connection_limit=5`,
    DIRECT_DATABASE_URL: `postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:${pgPort}/velnora?schema=public`,
    CORS_ORIGINS: "http://localhost:3000,http://127.0.0.1:3000",
    JWT_ACCESS_SECRET: "velnora_local_dev_jwt_secret_key_at_least_32_chars",
    COOKIE_SECURE: "false",
    RATE_LIMIT_MAX: "300",
    AUTH_RATE_LIMIT_MAX: "100",
    SWAGGER_ENABLED: "true",
  };

  execSync("npx prisma migrate deploy", { stdio: "inherit", env: dbEnv });
  execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env: dbEnv });

  const apiProc = spawn(process.execPath, ["--max-old-space-size=256", "dist/main.js"], {
    cwd: process.cwd(),
    env: dbEnv,
    stdio: "inherit",
  });

  await waitForUrl("http://127.0.0.1:4000/api/v1/health/ready", 90_000);
  console.log("\n✔ Velnora API ready at http://localhost:4000/api/v1 (Swagger: http://localhost:4000/api/docs)");

  const webDir = path.resolve(process.cwd(), "..", "retailflow");
  let shuttingDown = false;
  let webProc = spawn(
    process.execPath,
    ["--max-old-space-size=512", "./node_modules/next/dist/bin/next", "start", "-p", "3000"],
    {
      cwd: webDir,
      env: { ...process.env, NEXT_PUBLIC_API_URL: "http://localhost:4000/api/v1" },
      stdio: "inherit",
    },
  );
  const attachWebWatchdog = (proc: ReturnType<typeof spawn>) => {
    proc.on("exit", (code) => {
      if (!shuttingDown) {
        console.warn(`[Velnora] Web server exited (${code ?? "signal"}), restarting on :3000...`);
        webProc = spawn(
          process.execPath,
          ["--max-old-space-size=512", "./node_modules/next/dist/bin/next", "start", "-p", "3000"],
          {
            cwd: webDir,
            env: { ...process.env, NEXT_PUBLIC_API_URL: "http://localhost:4000/api/v1" },
            stdio: "inherit",
          },
        );
        attachWebWatchdog(webProc);
      }
    });
  };
  attachWebWatchdog(webProc);

  await waitForUrl("http://127.0.0.1:3000", 90_000);
  console.log("✔ Velnora Web ready at http://localhost:3000");
  console.log("  • Marketing & POS Preview: http://localhost:3000");
  console.log("  • Sign In / Register:      http://localhost:3000/login  |  http://localhost:3000/register");
  console.log("  • Authenticated Workspace: http://localhost:3000/app");
  console.log("  • Public Demo Sandbox:     http://localhost:3000/demo/app\n");

  const shutdown = async () => {
    shuttingDown = true;
    if (!webProc.killed) webProc.kill("SIGTERM");
    if (!apiProc.killed) apiProc.kill("SIGTERM");
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await new Promise(() => {
    // Keep daemon alive until terminated
  });
}

main().catch((err) => {
  console.error("Failed to start Velnora local stack:", err);
  process.exit(1);
});
