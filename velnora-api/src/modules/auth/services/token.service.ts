import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { CookieOptions, Response } from "express";
import * as jwt from "jsonwebtoken";
import type { AppEnv } from "../../../config/env.validation";

export const REFRESH_COOKIE_NAME = "velnora_refresh";
export const CSRF_COOKIE_NAME = "velnora_csrf";

export interface AccessTokenPayload {
  sub: string; // userId
  tid: string; // tenantId
  sid: string; // sessionId
  tv: number; // user tokenVersion
  rc: string; // roleCode (informational; PermissionsGuard uses authoritative DB permissions)
}

@Injectable()
export class TokenService {
  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  signAccessToken(payload: AccessTokenPayload): { token: string; expiresInSeconds: number } {
    const secret = this.config.get("JWT_ACCESS_SECRET", { infer: true });
    const issuer = this.config.get("JWT_ISSUER", { infer: true });
    const audience = this.config.get("JWT_AUDIENCE", { infer: true });
    const expiresInSeconds = this.config.get("JWT_ACCESS_TTL_SECONDS", { infer: true });

    const token = jwt.sign(
      {
        tid: payload.tid,
        sid: payload.sid,
        tv: payload.tv,
        rc: payload.rc,
      },
      secret,
      {
        algorithm: "HS256",
        subject: payload.sub,
        issuer,
        audience,
        expiresIn: expiresInSeconds,
        jwtid: randomUUID(),
      },
    );

    return { token, expiresInSeconds };
  }

  verifyAccessToken(token: string): AccessTokenPayload {
    const secret = this.config.get("JWT_ACCESS_SECRET", { infer: true });
    const issuer = this.config.get("JWT_ISSUER", { infer: true });
    const audience = this.config.get("JWT_AUDIENCE", { infer: true });

    try {
      const decoded = jwt.verify(token, secret, {
        algorithms: ["HS256"],
        issuer,
        audience,
      }) as jwt.JwtPayload;

      if (
        typeof decoded.sub !== "string" ||
        typeof decoded.tid !== "string" ||
        typeof decoded.sid !== "string" ||
        typeof decoded.tv !== "number" ||
        typeof decoded.rc !== "string"
      ) {
        throw new UnauthorizedException("Invalid access token claims");
      }

      return {
        sub: decoded.sub,
        tid: decoded.tid,
        sid: decoded.sid,
        tv: decoded.tv,
        rc: decoded.rc,
      };
    } catch {
      throw new UnauthorizedException("Invalid or expired access token");
    }
  }

  generateRefreshToken(): { raw: string; hash: string; expiresAt: Date } {
    const raw = randomBytes(32).toString("base64url");
    const hash = this.hashToken(raw);
    const ttlDays = this.config.get("REFRESH_TOKEN_TTL_DAYS", { infer: true });
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
    return { raw, hash, expiresAt };
  }

  hashToken(raw: string): string {
    return createHash("sha256").update(raw).digest("hex");
  }

  generateCsrfToken(): string {
    return randomBytes(24).toString("base64url");
  }

  private refreshCookieOptions(): CookieOptions {
    const secure = this.config.get("COOKIE_SECURE", { infer: true });
    const domain = this.config.get("COOKIE_DOMAIN", { infer: true });
    const ttlDays = this.config.get("REFRESH_TOKEN_TTL_DAYS", { infer: true });

    return {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/api/v1/auth",
      maxAge: ttlDays * 24 * 60 * 60 * 1000,
      ...(domain ? { domain } : {}),
    };
  }

  private csrfCookieOptions(): CookieOptions {
    const secure = this.config.get("COOKIE_SECURE", { infer: true });
    const domain = this.config.get("COOKIE_DOMAIN", { infer: true });
    const ttlDays = this.config.get("REFRESH_TOKEN_TTL_DAYS", { infer: true });

    return {
      httpOnly: false, // Intentionally readable by frontend JS for double-submit X-CSRF-Token header
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: ttlDays * 24 * 60 * 60 * 1000,
      ...(domain ? { domain } : {}),
    };
  }

  setAuthCookies(res: Response, rawRefreshToken: string): string {
    const csrfToken = this.generateCsrfToken();
    res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, this.refreshCookieOptions());
    res.cookie(CSRF_COOKIE_NAME, csrfToken, this.csrfCookieOptions());
    return csrfToken;
  }

  clearAuthCookies(res: Response): void {
    const refreshOpts = { ...this.refreshCookieOptions() };
    delete refreshOpts.maxAge;
    const csrfOpts = { ...this.csrfCookieOptions() };
    delete csrfOpts.maxAge;
    res.clearCookie(REFRESH_COOKIE_NAME, refreshOpts);
    res.clearCookie(CSRF_COOKIE_NAME, csrfOpts);
  }
}
