import { validateEnv } from "../src/config/env.validation";
import { redactMetadata } from "../src/common/logger/structured-logger.service";

describe("Environment validation & secret redaction", () => {
  it("parses valid configuration with sensible defaults", () => {
    const env = validateEnv({
      DATABASE_URL: "postgresql://velnora_app:dev@localhost:5432/velnora",
      CORS_ORIGINS: "http://localhost:3000, https://app.velnora.example",
    });

    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://app.velnora.example"]);
    expect(env.RATE_LIMIT_MAX).toBe(100);
    expect(env.SWAGGER_ENABLED).toBe(true);
  });

  it("rejects missing or non-PostgreSQL DATABASE_URL without echoing secret values", () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    let message = "";
    try {
      validateEnv({ DATABASE_URL: "mysql://super_secret_pw@localhost/db" });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("DATABASE_URL");
    expect(message).not.toContain("super_secret_pw");
  });

  it("rejects out-of-range ports", () => {
    expect(() =>
      validateEnv({
        DATABASE_URL: "postgresql://velnora_app:dev@localhost:5432/velnora",
        PORT: "99999",
      }),
    ).toThrow(/PORT/);
  });

  it("redacts sensitive keys recursively in structured logs", () => {
    const clean = redactMetadata({
      requestId: "req-1",
      password: "secret",
      nested: { authorization: "Bearer abc", ok: true },
    }) as Record<string, unknown>;

    expect(clean.requestId).toBe("req-1");
    expect(clean.password).toBe("[REDACTED]");
    expect((clean.nested as Record<string, unknown>).authorization).toBe("[REDACTED]");
    expect((clean.nested as Record<string, unknown>).ok).toBe(true);
  });
});
