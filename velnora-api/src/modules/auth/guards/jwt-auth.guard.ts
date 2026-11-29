import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../../../database/prisma.service";
import type { AuthenticatedRequest } from "../auth.types";
import { IS_PUBLIC_KEY } from "../decorators/auth.decorators";
import type { PermissionCode } from "../permissions.registry";
import { TokenService } from "../services/token.service";

interface SessionContextRow {
  user_id: string;
  user_email: string;
  user_full_name: string;
  user_status: string;
  token_version: number;
  tenant_id: string;
  tenant_slug: string;
  tenant_name: string;
  tenant_status: string;
  membership_id: string;
  membership_status: string;
  role_id: string;
  role_code: string;
  role_name: string;
  session_revoked_at: Date | null;
  session_expires_at: Date;
  permissions: string[];
}

/**
 * Global deny-by-default JWT authentication guard.
 * Verifies Bearer JWT signature/claims AND checks live database state:
 *  - user is ACTIVE and token_version matches (instant invalidation on password change / logout-all)
 *  - tenant is ACTIVE
 *  - membership is ACTIVE
 *  - refresh session referenced by `sid` is neither revoked nor expired
 *  - authoritative permissions are loaded from DB (never trusted from client input)
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.header("authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new UnauthorizedException("Authentication required");
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedException("Authentication required");
    }

    const payload = this.tokenService.verifyAccessToken(token);

    const rows = await this.prisma.$queryRaw<SessionContextRow[]>`
      SELECT * FROM auth_resolve_session_context(
        ${payload.sid}::uuid,
        ${payload.tid}::uuid,
        ${payload.sub}::uuid
      )
    `;
    const row = rows[0];
    if (!row) {
      throw new UnauthorizedException("Session is no longer valid");
    }
    if (row.user_status !== "ACTIVE") {
      throw new UnauthorizedException("User account is not active");
    }
    if (row.token_version !== payload.tv) {
      throw new UnauthorizedException("Token has been invalidated");
    }
    if (row.tenant_status !== "ACTIVE") {
      throw new UnauthorizedException("Business workspace is not active");
    }
    if (row.membership_status !== "ACTIVE") {
      throw new UnauthorizedException("Workspace membership is not active");
    }
    if (row.session_revoked_at !== null || new Date(row.session_expires_at).getTime() <= Date.now()) {
      throw new UnauthorizedException("Session has been revoked or expired");
    }

    req.auth = {
      userId: row.user_id,
      email: row.user_email,
      fullName: row.user_full_name,
      tokenVersion: row.token_version,
      tenantId: row.tenant_id,
      tenantSlug: row.tenant_slug,
      tenantName: row.tenant_name,
      membershipId: row.membership_id,
      roleId: row.role_id,
      roleCode: row.role_code,
      roleName: row.role_name,
      sessionId: payload.sid,
      permissions: (row.permissions ?? []) as PermissionCode[],
    };

    return true;
  }
}
