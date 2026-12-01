import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { SEED_DEV_PASSWORD } from "../prisma/seed";

interface LatencyStats {
  concurrency: number;
  poolSize: number;
  requests: number;
  errors: number;
  errorRatePct: number;
  durationSec: number;
  rps: number;
  p50Ms: number;
  p95Ms: number;
  apiRssMb: number;
  pgRssMb: number;
  activeDbConnections: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(1));
}

function getProcessRssMb(pid: number): number {
  try {
    const out = execSync(
      `powershell -NoProfile -Command "(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).WorkingSet64"`,
      { encoding: "utf8" },
    ).trim();
    const bytes = Number(out);
    return Number.isFinite(bytes) ? Number((bytes / (1024 * 1024)).toFixed(1)) : 0;
  } catch {
    return 0;
  }
}

function getPostgresTotalRssMb(): number {
  try {
    const out = execSync(
      `powershell -NoProfile -Command "((Get-Process postgres -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum)"`,
      { encoding: "utf8" },
    ).trim();
    const bytes = Number(out);
    return Number.isFinite(bytes) ? Number((bytes / (1024 * 1024)).toFixed(1)) : 0;
  } catch {
    return 0;
  }
}

async function waitForUrl(url: string, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function runPoolBenchmark(
  pg: EmbeddedPostgres,
  pgPort: number,
  apiPort: number,
  poolSize: number,
  concurrencyLevels: number[],
): Promise<LatencyStats[]> {
  const apiBase = `http://127.0.0.1:${apiPort}/api/v1`;
  const env = {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(apiPort),
    DATABASE_URL: `postgresql://velnora_app:velnora_app_local_dev@127.0.0.1:${pgPort}/velnora?schema=public&connection_limit=${poolSize}`,
    DIRECT_DATABASE_URL: `postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:${pgPort}/velnora?schema=public`,
    CORS_ORIGINS: "http://localhost:3000",
    JWT_ACCESS_SECRET: "velnora_local_benchmark_jwt_secret_at_least_32_chars",
    COOKIE_SECURE: "true",
    RATE_LIMIT_MAX: "5000",
    AUTH_RATE_LIMIT_MAX: "500",
    SWAGGER_ENABLED: "false",
  };

  const apiProc = spawn(process.execPath, ["--max-old-space-size=256", "dist/main.js"], {
    cwd: process.cwd(),
    env,
    stdio: "ignore",
  });

  const results: LatencyStats[] = [];
  try {
    await waitForUrl(`${apiBase}/health/ready`, 60_000);

    // Login once and create a dedicated high-stock benchmark product so checkout tests never exhaust seeded SKUs
    const loginRes = await fetch(`${apiBase}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "nimali@lankalinen.example", password: SEED_DEV_PASSWORD }),
    });
    const loginJson = (await loginRes.json()) as { data: { accessToken: string } };
    const token = loginJson.data.accessToken;
    const authHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    const locsRes = await fetch(`${apiBase}/inventory/locations`, { headers: authHeaders });
    const locsJson = (await locsRes.json()) as { data: Array<{ id: string; isDefault: boolean }> };
    const locationId = (locsJson.data.find((l) => l.isDefault) ?? locsJson.data[0]).id;

    const benchSku = `BENCH-P${poolSize}-${Date.now().toString().slice(-5)}`;
    const prodRes = await fetch(`${apiBase}/products`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: `Benchmark Tee Pool ${poolSize}`,
        variants: [{ sku: benchSku, name: "Standard", costPrice: 1000, sellingPrice: 2500, initialStock: 5000 }],
      }),
    });
    const prodJson = (await prodRes.json()) as { data: { id: string; variants: Array<{ id: string }> } };
    const variantId = prodJson.data.variants[0].id;

    const pgClient = pg.getPgClient("velnora");
    await pgClient.connect();

    try {
      for (const concurrency of concurrencyLevels) {
        const roundsPerUser = concurrency <= 5 ? 8 : concurrency <= 15 ? 6 : 4;
        const latencies: number[] = [];
        let errors = 0;
        let maxDbConns = 0;

        const startedAt = performance.now();

        const workers = Array.from({ length: concurrency }, async (_, workerIdx) => {
          for (let r = 0; r < roundsPerUser; r++) {
            const op = (workerIdx + r) % 6;
            const t0 = performance.now();
            try {
              let res: Response;
              if (op === 0) {
                res = await fetch(`${apiBase}/products?search=Linen`, { headers: authHeaders });
              } else if (op === 1) {
                res = await fetch(`${apiBase}/inventory/balances`, { headers: authHeaders });
              } else if (op === 2) {
                res = await fetch(`${apiBase}/orders/dashboard/summary`, { headers: authHeaders });
              } else if (op === 3) {
                res = await fetch(`${apiBase}/orders?page=1&pageSize=20`, { headers: authHeaders });
              } else if (op === 4) {
                const idem = `bench-p${poolSize}-c${concurrency}-w${workerIdx}-r${r}`;
                res = await fetch(`${apiBase}/pos/checkout`, {
                  method: "POST",
                  headers: authHeaders,
                  body: JSON.stringify({
                    idempotencyKey: idem,
                    locationId,
                    lines: [{ variantId, quantity: 1 }],
                    payments: [{ method: "CASH", amount: 2500 }],
                  }),
                });
              } else {
                // Duplicate idempotent replay check
                const idem = `bench-p${poolSize}-c${concurrency}-w${workerIdx}-r${Math.max(0, r - 1)}`;
                res = await fetch(`${apiBase}/pos/checkout`, {
                  method: "POST",
                  headers: authHeaders,
                  body: JSON.stringify({
                    idempotencyKey: idem,
                    locationId,
                    lines: [{ variantId, quantity: 1 }],
                    payments: [{ method: "CASH", amount: 2500 }],
                  }),
                });
              }
              await res.arrayBuffer();
              if (!res.ok) errors++;
            } catch {
              errors++;
            } finally {
              latencies.push(performance.now() - t0);
            }
          }
        });

        const connProbe = setInterval(async () => {
          try {
            const q = await pgClient.query(
              "SELECT count(*)::int AS c FROM pg_stat_activity WHERE datname = 'velnora' AND usename = 'velnora_app'",
            );
            const c = Number(q.rows[0]?.c ?? 0);
            if (c > maxDbConns) maxDbConns = c;
          } catch {
            // ignore probe error
          }
        }, 120);

        await Promise.all(workers);
        clearInterval(connProbe);

        const durationSec = (performance.now() - startedAt) / 1000;
        latencies.sort((a, b) => a - b);
        const totalReqs = latencies.length;

        const apiRssMb = apiProc.pid ? getProcessRssMb(apiProc.pid) : 0;
        const pgRssMb = getPostgresTotalRssMb();

        results.push({
          concurrency,
          poolSize,
          requests: totalReqs,
          errors,
          errorRatePct: Number(((errors / Math.max(totalReqs, 1)) * 100).toFixed(2)),
          durationSec: Number(durationSec.toFixed(2)),
          rps: Number((totalReqs / Math.max(durationSec, 0.01)).toFixed(1)),
          p50Ms: percentile(latencies, 50),
          p95Ms: percentile(latencies, 95),
          apiRssMb,
          pgRssMb,
          activeDbConnections: maxDbConns,
        });
      }
    } finally {
      await pgClient.end();
    }
  } finally {
    if (!apiProc.killed) apiProc.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 800));
  }

  return results;
}

async function main() {
  const pgPort = 5441;
  const apiPort = 4011;
  const dataDir = path.join(process.cwd(), ".pg-bench-data");
  if (fs.existsSync(dataDir)) fs.rmSync(dataDir, { recursive: true, force: true });

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "velnora_owner",
    password: "velnora_owner_local_dev",
    port: pgPort,
    persistent: false,
  });

  console.log(`Host: ${os.cpus()[0]?.model ?? "CPU"} (${os.cpus().length} logical cores) | Total RAM: ${(os.totalmem() / (1024 ** 3)).toFixed(1)} GB`);

  await pg.initialise();
  await pg.start();
  try {
    await pg.createDatabase("velnora");
    const initClient = pg.getPgClient("velnora");
    await initClient.connect();
    try {
      const initSql = fs.readFileSync(path.join(process.cwd(), "docker", "postgres", "init-roles.sql"), "utf8");
      await initClient.query(initSql);
    } finally {
      await initClient.end();
    }

    const dbEnv = {
      ...process.env,
      DATABASE_URL: `postgresql://velnora_app:velnora_app_local_dev@127.0.0.1:${pgPort}/velnora?schema=public`,
      DIRECT_DATABASE_URL: `postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:${pgPort}/velnora?schema=public`,
    };
    execSync("npx prisma migrate deploy", { stdio: "ignore", env: dbEnv });
    execSync("npx tsx prisma/seed.ts", { stdio: "ignore", env: dbEnv });

    const levels = [1, 5, 10, 15, 25];
    console.log("\n=== Benchmarking connection_limit=5 ===");
    const res5 = await runPoolBenchmark(pg, pgPort, apiPort, 5, levels);
    console.table(res5);

    console.log("\n=== Benchmarking connection_limit=10 ===");
    const res10 = await runPoolBenchmark(pg, pgPort, apiPort, 10, levels);
    console.table(res10);

    console.log("\nJSON_BENCHMARK_SUMMARY:");
    console.log(JSON.stringify({ pool5: res5, pool10: res10 }));
  } finally {
    await pg.stop();
    if (fs.existsSync(dataDir)) fs.rmSync(dataDir, { recursive: true, force: true });
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
