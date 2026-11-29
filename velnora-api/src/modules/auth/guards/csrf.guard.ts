import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { timingSafeEqual } from "node:crypto";
import type { AppEnv } from "../../../config/env.validation";
import type { AuthenticatedRequest } from "../auth.types";
import { CSRF_COOKIE_NAME } from "../services/token.service";

/**
 * Protects cookie-authenticated state-changing endpoints (/auth/refresh, /auth/logout) against CSRF:
 *  1. If Origin or Referer header is sent by the browser, its origin MUST match CORS_ORIGINS.
 *  2. Double-submit token check: X-CSRF-Token header MUST match the velnora_csrf cookie.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const allowedOrigins = this.config.get("CORS_ORIGINS", { infer: true });

    const origin = req.header("origin");
    const referer = req.header("referer");
    if (origin) {
      if (!allowedOrigins.includes(origin)) {
        throw new ForbiddenException("CSRF origin check failed");
      }
    } else if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!allowedOrigins.includes(refOrigin)) {
          throw new ForbiddenException("CSRF referer check failed");
        }
      } catch {
        throw new ForbiddenException("CSRF referer header is invalid");
      }
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
    const headerToken = req.header("x-csrf-token");
    if (!cookieToken || !headerToken) {
      throw new ForbiddenException("Missing CSRF token");
    }

    const a = Buffer.from(cookieToken);
    const b = Buffer.from(headerToken);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new ForbiddenException("Invalid CSRF token");
    }

    return true;
  }
}
