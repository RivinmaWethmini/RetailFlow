import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((v) => v.startsWith("postgresql://") || v.startsWith("postgres://"), {
      message: "DATABASE_URL must be a valid PostgreSQL connection URI",
    }),
  DIRECT_DATABASE_URL: z
    .string()
    .optional()
    .refine((v) => !v || v.startsWith("postgresql://") || v.startsWith("postgres://"), {
      message: "DIRECT_DATABASE_URL must be a valid PostgreSQL connection URI",
    }),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((raw) =>
      raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  RATE_LIMIT_TTL_MS: z.coerce.number().int().min(1000).default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(100),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  SWAGGER_ENABLED: z
    .union([z.boolean(), z.string()])
    .default("true")
    .transform((v) => v === true || v === "true"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    // Only report field names and validation reasons — NEVER echo raw secret values
    const summary = parsed.error.issues
      .map((i) => `${i.path.join(".") || "env"}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${summary}`);
  }
  return parsed.data;
}
