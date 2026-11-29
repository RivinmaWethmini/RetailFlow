import { validateEnv } from "../src/config/env.validation";
import { redactMetadata } from "../src/common/logger/structured-logger.service";

const VALID_BASE = {
  DATABASE_URL: "postgresql://velnora_app:dev@localhost:5432/velnora",
  JWT_ACCESS_SECRET: "a_very_secure_test_secret_key_at_least_32_chars_long",
};

describe("Environment validation & secret redaction", () => {
  it("parses valid configuration with sensible defaults", () => {
    const env = validateEnv({
      ...VALID_BASE,
      CORS_ORIGINS: "http://localhost:3000, https://app.velnora.example",
    });

    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://app.velnora.example"]);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.SWAGGER_ENABLED).toBe(true);
  });

  it("rejects missing or short JWT_ACCESS_SECRET without echoing the secret", () => {
    let msg = "";
    try {
      validateEnv({ ...VALID_BASE, JWT_ACCESS_SECRET: "too_short_secret" });
    } catch (err) {
      msg = (err as Error).message;
    }
    expect(msg).toContain("JWT_ACCESS_SECRET");
    expect(msg).not.toContain("too_short_secret");
  });

  it("rejects COOKIE_SECURE=false when NODE_ENV=production", () => {
    expect(() =>
      validateEnv({
        ...VALID_BASE,
        NODE_ENV: "production",
        COOKIE_SECURE: "false",
      }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it("rejects missing or non-PostgreSQL DATABASE_URL without echoing secret values", () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    let message = "";
    try {
      validateEnv({ ...VALID_BASE, DATABASE_URL: "mysql://super_secret_pw@localhost/db" });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("DATABASE_URL");
    expect(message).not.toContain("super_secret_pw");
  });

  it("rejects out-of-range ports", () => {
    expect(() => validateEnv({ ...VALID_BASE, PORT: "99999" })).toThrow(/PORT/);
  });

  it("redacts sensitive keys recursively in structured logs", () => {
    const clean = redactMetadata({
      requestId: "req-1",
      password: "secret",
      nested: { authorization: "Bearer abc", cookie: "velnora_refresh=xyz", ok: true },
    }) as Record<string, unknown>;

    expect(clean.requestId).toBe("req-1");
    expect(clean.password).toBe("[REDACTED]");
    expect((clean.nested as Record<string, unknown>).authorization).toBe("[REDACTED]");
    expect((clean.nested as Record<string, unknown>).cookie).toBe("[REDACTED]");
    expect((clean.nested as Record<string, unknown>).ok).toBe(true);
  });
});
