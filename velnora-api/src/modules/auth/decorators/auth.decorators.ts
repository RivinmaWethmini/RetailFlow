import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { AuthContext, AuthenticatedRequest } from "../auth.types";
import type { PermissionCode } from "../permissions.registry";

export const IS_PUBLIC_KEY = "velnora:isPublic";
export const REQUIRED_PERMISSIONS_KEY = "velnora:requiredPermissions";

/** Marks a route as accessible without a Bearer JWT. Deny-by-default applies everywhere else. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Enforces server-side RBAC permission checks via PermissionsGuard. */
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

/** Injects the verified AuthContext populated by JwtAuthGuard. */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.auth) {
      throw new Error("AuthContext is unavailable on an unauthenticated route");
    }
    return req.auth;
  },
);
