import { z } from "zod";

export const envSchema = z
  .object({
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
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(5).default(20),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
    SWAGGER_ENABLED: z
      .union([z.boolean(), z.string()])
      .default("true")
      .transform((v) => v === true || v === "true"),

    // Phase 3.2 Authentication & Session Configuration
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
    JWT_ISSUER: z.string().min(2).default("velnora-api"),
    JWT_AUDIENCE: z.string().min(2).default("velnora-web"),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    COOKIE_SECURE: z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === true || v === "true")),
    COOKIE_DOMAIN: z.string().optional().transform((v) => (v && v.trim() ? v.trim() : undefined)),
  })
  .superRefine((data, ctx) => {
    // Prevent insecure local-development cookie config from ever running in production
    if (data.NODE_ENV === "production" && data.COOKIE_SECURE === false) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["COOKIE_SECURE"],
        message: "COOKIE_SECURE cannot be false in production",
      });
    }
  })
  .transform((data) => ({
    ...data,
    COOKIE_SECURE: data.COOKIE_SECURE ?? data.NODE_ENV === "production",
  }));

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    // Report only field names & reasons — NEVER echo raw secret values
    const summary = parsed.error.issues
      .map((i) => `${i.path.join(".") || "env"}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${summary}`);
  }
  return parsed.data;
}
