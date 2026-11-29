import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AuthenticatedRequest } from "../auth.types";
import { IS_PUBLIC_KEY, REQUIRED_PERMISSIONS_KEY } from "../decorators/auth.decorators";
import type { PermissionCode } from "../permissions.registry";

/**
 * Authoritative server-side RBAC guard. Runs after JwtAuthGuard.
 * Any route annotated with @RequirePermissions(...) denies access unless the authenticated
 * membership's role possesses EVERY required permission.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const required = this.reflector.getAllAndOverride<PermissionCode[]>(REQUIRED_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const granted = new Set(req.auth?.permissions ?? []);
    const missing = required.filter((p) => !granted.has(p));

    if (missing.length > 0) {
      throw new ForbiddenException("You do not have permission to perform this action");
    }

    return true;
  }
}
