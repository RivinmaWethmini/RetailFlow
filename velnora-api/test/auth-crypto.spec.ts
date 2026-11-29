import { ConfigService } from "@nestjs/config";
import * as jwt from "jsonwebtoken";
import type { AppEnv } from "../src/config/env.validation";
import { normalizeEmail, PasswordService } from "../src/modules/auth/services/password.service";
import { TokenService } from "../src/modules/auth/services/token.service";

describe("Authentication Cryptography (Argon2id & JWT)", () => {
  const passwords = new PasswordService();
  const secret = "unit_test_jwt_secret_key_with_plenty_of_entropy_2026";
  const mockConfig = {
    get: (key: keyof AppEnv) => {
      const map: Partial<AppEnv> = {
        JWT_ACCESS_SECRET: secret,
        JWT_ISSUER: "velnora-api",
        JWT_AUDIENCE: "velnora-web",
        JWT_ACCESS_TTL_SECONDS: 900,
        REFRESH_TOKEN_TTL_DAYS: 14,
        COOKIE_SECURE: false,
      };
      return map[key];
    },
  } as unknown as ConfigService<AppEnv, true>;
  const tokens = new TokenService(mockConfig);

  it("hashes and verifies passwords with Argon2id", async () => {
    const encoded = await passwords.hash("StrongPass#2026");
    expect(encoded).toContain("$argon2id$");
    expect(await passwords.verify(encoded, "StrongPass#2026")).toBe(true);
    expect(await passwords.verify(encoded, "WrongPass#2026")).toBe(false);
    expect(await passwords.verifyOrDummy(null, "Anything#1")).toBe(false);
  });

  it("normalizes email addresses consistently", () => {
    expect(normalizeEmail("  Nimali.Perera@Example.COM  ")).toBe("nimali.perera@example.com");
  });

  it("signs and verifies HS256 JWTs and rejects tampered, expired, wrong-audience, or alg:none tokens", () => {
    const { token, expiresInSeconds } = tokens.signAccessToken({
      sub: "u1",
      tid: "t1",
      sid: "s1",
      tv: 1,
      rc: "owner",
    });
    expect(expiresInSeconds).toBe(900);
    expect(tokens.verifyAccessToken(token)).toEqual({
      sub: "u1",
      tid: "t1",
      sid: "s1",
      tv: 1,
      rc: "owner",
    });

    // Wrong signing secret
    const forged = jwt.sign({ tid: "t1", sid: "s1", tv: 1, rc: "owner" }, "wrong_secret_123456789012345678901234", {
      subject: "u1",
      issuer: "velnora-api",
      audience: "velnora-web",
    });
    expect(() => tokens.verifyAccessToken(forged)).toThrow();

    // Expired token
    const expired = jwt.sign({ tid: "t1", sid: "s1", tv: 1, rc: "owner" }, secret, {
      subject: "u1",
      issuer: "velnora-api",
      audience: "velnora-web",
      expiresIn: -10,
    });
    expect(() => tokens.verifyAccessToken(expired)).toThrow();

    // Wrong audience
    const badAud = jwt.sign({ tid: "t1", sid: "s1", tv: 1, rc: "owner" }, secret, {
      subject: "u1",
      issuer: "velnora-api",
      audience: "other-app",
    });
    expect(() => tokens.verifyAccessToken(badAud)).toThrow();

    // alg: none attack
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ sub: "u1", tid: "t1", sid: "s1", tv: 1, rc: "owner", iss: "velnora-api", aud: "velnora-web" })).toString("base64url");
    expect(() => tokens.verifyAccessToken(`${header}.${payload}.`)).toThrow();
  });

  it("generates cryptographically random refresh tokens with deterministic SHA-256 hashes", () => {
    const a = tokens.generateRefreshToken();
    const b = tokens.generateRefreshToken();
    expect(a.raw).not.toBe(b.raw);
    expect(a.hash).toHaveLength(64);
    expect(tokens.hashToken(a.raw)).toBe(a.hash);
  });
});
