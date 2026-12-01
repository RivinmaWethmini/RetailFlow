import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { PrismaService } from "../../../database/prisma.service";
import { TenantDbService } from "../../../database/tenant-db.service";
import type { AuthContext } from "../auth.types";
import { ChangePasswordDto, LoginDto, RegisterDto, SwitchTenantDto } from "../dto/auth.dto";
import { DEFAULT_ROLES, PERMISSION_DEFINITIONS, type PermissionCode } from "../permissions.registry";
import { AuditService } from "./audit.service";
import { normalizeEmail, PasswordService } from "./password.service";
import { TokenService } from "./token.service";

interface MembershipRow {
  membership_id: string;
  tenant_id: string;
  tenant_slug: string;
  tenant_name: string;
  tenant_status: string;
  tenant_category: string;
  tenant_country: string;
  tenant_currency: string;
  tenant_timezone: string;
  role_id: string;
  role_code: string;
  role_name: string;
  membership_status: string;
}

interface RefreshLookupRow {
  id: string;
  tenant_id: string;
  user_id: string;
  family_id: string;
  replaced_by_id: string | null;
  expires_at: Date;
  revoked_at: Date | null;
}

interface LockedSessionRow {
  id: string;
  tenant_id: string;
  user_id: string;
  family_id: string;
  replaced_by_id: string | null;
  expires_at: Date;
  revoked_at: Date | null;
}

export interface SessionMetadata {
  userAgent?: string;
  ipAddress?: string;
  requestId?: string;
}

export interface AuthSessionResult {
  accessToken: string;
  expiresInSeconds: number;
  rawRefreshToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
  };
  activeTenant: {
    id: string;
    slug: string;
    name: string;
    category: string;
    country: string;
    currency: string;
    timezone: string;
  };
  role: {
    id: string;
    code: string;
    name: string;
  };
  permissions: PermissionCode[];
  memberships: Array<{
    membershipId: string;
    tenantId: string;
    tenantSlug: string;
    tenantName: string;
    roleCode: string;
    roleName: string;
  }>;
  sessionId: string;
}

function slugifyBusinessName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = randomBytes(3).toString("hex");
  return `${base || "business"}-${suffix}`;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantDb: TenantDbService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  private async loadUserMemberships(userId: string): Promise<MembershipRow[]> {
    return this.prisma.$queryRaw<MembershipRow[]>`
      SELECT * FROM auth_get_user_memberships(${userId}::uuid)
    `;
  }

  private async loadRolePermissions(tx: Prisma.TransactionClient, tenantId: string, roleId: string): Promise<PermissionCode[]> {
    const rows = await tx.rolePermission.findMany({
      where: { tenantId, roleId },
      include: { permission: { select: { code: true } } },
    });
    return rows.map((r) => r.permission.code as PermissionCode).sort();
  }

  private formatMemberships(rows: MembershipRow[]) {
    return rows
      .filter((m) => m.membership_status === "ACTIVE" && m.tenant_status === "ACTIVE")
      .map((m) => ({
        membershipId: m.membership_id,
        tenantId: m.tenant_id,
        tenantSlug: m.tenant_slug,
        tenantName: m.tenant_name,
        roleCode: m.role_code,
        roleName: m.role_name,
      }));
  }

  async register(dto: RegisterDto, meta: SessionMetadata): Promise<AuthSessionResult> {
    if (dto.password !== dto.passwordConfirm) {
      throw new BadRequestException("Password and password confirmation do not match");
    }

    const email = normalizeEmail(dto.email);
    const passwordHash = await this.passwords.hash(dto.password);

    // Ensure canonical permission records exist (idempotent global catalog)
    const existingPerms = await this.prisma.permission.findMany({ select: { id: true, code: true } });
    const permIdByCode = new Map(existingPerms.map((p) => [p.code, p.id]));
    for (const def of PERMISSION_DEFINITIONS) {
      if (!permIdByCode.has(def.code)) {
        try {
          const created = await this.prisma.permission.create({
            data: { id: def.id, code: def.code, module: def.module, description: def.description },
          });
          permIdByCode.set(created.code, created.id);
        } catch {
          const existing = await this.prisma.permission.findUnique({ where: { code: def.code } });
          if (existing) permIdByCode.set(existing.code, existing.id);
        }
      }
    }

    const tenantId = randomUUID();
    const userId = randomUUID();
    const sessionId = randomUUID();
    const familyId = randomUUID();
    const refresh = this.tokens.generateRefreshToken();
    const slug = slugifyBusinessName(dto.businessName);
    const now = new Date();

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        // 1. Create global Tenant & User (unique email prevents duplicate identities or unauthenticated attachment)
        const tenant = await tx.tenant.create({
          data: {
            id: tenantId,
            slug,
            name: dto.businessName.trim(),
            category: dto.category ?? "retail",
            country: (dto.country ?? "LK").trim(),
            currency: (dto.currency ?? "LKR").trim().toUpperCase(),
            timezone: (dto.timezone ?? "Asia/Colombo").trim(),
            locale: "en-LK",
            termsAcceptedAt: now,
          },
        });

        const user = await tx.user.create({
          data: {
            id: userId,
            email,
            passwordHash,
            fullName: dto.fullName.trim(),
            status: "ACTIVE",
            tokenVersion: 1,
            lastLoginAt: now,
            passwordChangedAt: now,
          },
        });

        // 2. Establish transaction-local tenant RLS context for the newly created tenant
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenant.id}, true)`;

        // 3. Provision default system roles & role-permission mappings under normal RLS
        let ownerRole: { id: string; code: string; name: string } | null = null;
        for (const def of DEFAULT_ROLES) {
          const role = await tx.role.create({
            data: {
              id: randomUUID(),
              tenantId: tenant.id,
              code: def.code,
              name: def.name,
              description: def.description,
              isSystem: true,
            },
          });
          if (def.code === "owner") {
            ownerRole = { id: role.id, code: role.code, name: role.name };
          }
          const mappingRows = def.permissions
            .map((code) => permIdByCode.get(code))
            .filter((id): id is string => Boolean(id))
            .map((permissionId) => ({
              tenantId: tenant.id,
              roleId: role.id,
              permissionId,
            }));
          if (mappingRows.length > 0) {
            await tx.rolePermission.createMany({ data: mappingRows });
          }
        }

        if (!ownerRole) {
          throw new Error("Failed to provision owner role");
        }

        // 4. Create Owner TenantMembership & default Main Store inventory location
        const membership = await tx.tenantMembership.create({
          data: {
            id: randomUUID(),
            tenantId: tenant.id,
            userId: user.id,
            roleId: ownerRole.id,
            status: "ACTIVE",
          },
        });

        const defaultLocation = await tx.inventoryLocation.create({
          data: {
            id: randomUUID(),
            tenantId: tenant.id,
            code: "MAIN",
            name: "Main Store",
            type: "STORE",
            isDefault: true,
            isActive: true,
          },
        });

        await tx.cashRegister.create({
          data: {
            id: randomUUID(),
            tenantId: tenant.id,
            locationId: defaultLocation.id,
            code: "REG-01",
            name: "Main Counter",
            isActive: true,
          },
        });

        // 5. Create initial RefreshTokenSession
        await tx.refreshTokenSession.create({
          data: {
            id: sessionId,
            tenantId: tenant.id,
            userId: user.id,
            tokenHash: refresh.hash,
            familyId,
            userAgent: meta.userAgent?.slice(0, 250) ?? null,
            ipAddress: meta.ipAddress?.slice(0, 60) ?? null,
            expiresAt: refresh.expiresAt,
            lastUsedAt: now,
          },
        });

        // 6. Write initial immutable AuditLog
        await this.audit.recordInTx(tx, {
          tenantId: tenant.id,
          actorUserId: user.id,
          action: "auth.registered",
          outcome: "SUCCESS",
          resourceType: "tenant",
          resourceId: tenant.id,
          requestId: meta.requestId,
          metadata: { slug: tenant.slug, category: tenant.category, currency: tenant.currency },
        });

        const permissions = await this.loadRolePermissions(tx, tenant.id, ownerRole.id);
        return { tenant, user, ownerRole, membership, permissions };
      });

      const signed = this.tokens.signAccessToken({
        sub: result.user.id,
        tid: result.tenant.id,
        sid: sessionId,
        tv: result.user.tokenVersion,
        rc: result.ownerRole.code,
      });

      return {
        accessToken: signed.token,
        expiresInSeconds: signed.expiresInSeconds,
        rawRefreshToken: refresh.raw,
        user: {
          id: result.user.id,
          email: result.user.email,
          fullName: result.user.fullName,
        },
        activeTenant: {
          id: result.tenant.id,
          slug: result.tenant.slug,
          name: result.tenant.name,
          category: result.tenant.category,
          country: result.tenant.country,
          currency: result.tenant.currency,
          timezone: result.tenant.timezone,
        },
        role: result.ownerRole,
        permissions: result.permissions,
        memberships: [
          {
            membershipId: result.membership.id,
            tenantId: result.tenant.id,
            tenantSlug: result.tenant.slug,
            tenantName: result.tenant.name,
            roleCode: result.ownerRole.code,
            roleName: result.ownerRole.name,
          },
        ],
        sessionId,
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        // Safe message — tells user to sign in if they already have an account, preventing duplicate identities
        throw new ConflictException(
          "An account with this email already exists. Please sign in to manage or add businesses.",
        );
      }
      throw err;
    }
  }

  async login(dto: LoginDto, meta: SessionMetadata): Promise<AuthSessionResult> {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({ where: { email } });

    const passwordValid = await this.passwords.verifyOrDummy(user?.passwordHash, dto.password);

    if (!user || !passwordValid) {
      // Log failed attempt in the user's first tenant when a user record exists
      if (user) {
        const memberships = await this.loadUserMemberships(user.id);
        const primary = memberships[0];
        if (primary) {
          await this.audit.record({
            tenantId: primary.tenant_id,
            actorUserId: user.id,
            action: "auth.login_failed",
            outcome: "FAILURE",
            resourceType: "user",
            resourceId: user.id,
            requestId: meta.requestId,
            metadata: { reason: "invalid_credentials" },
          });
        }
      }
      // Generic message prevents user enumeration
      throw new UnauthorizedException("Invalid email or password");
    }

    if (user.status !== "ACTIVE") {
      throw new UnauthorizedException("Invalid email or password");
    }

    const allMemberships = await this.loadUserMemberships(user.id);
    const activeMemberships = allMemberships.filter(
      (m) => m.membership_status === "ACTIVE" && m.tenant_status === "ACTIVE",
    );

    if (activeMemberships.length === 0) {
      const anyMembership = allMemberships[0];
      if (anyMembership) {
        await this.audit.record({
          tenantId: anyMembership.tenant_id,
          actorUserId: user.id,
          action: "auth.login_failed",
          outcome: "DENIED",
          resourceType: "tenant_membership",
          resourceId: anyMembership.membership_id,
          requestId: meta.requestId,
          metadata: { reason: "inactive_membership_or_tenant" },
        });
      }
      throw new ForbiddenException("No active business membership is available for this account");
    }

    const chosen = dto.tenantSlug
      ? activeMemberships.find((m) => m.tenant_slug === dto.tenantSlug)
      : activeMemberships[0];

    if (!chosen) {
      throw new ForbiddenException("You do not have an active membership for the requested business");
    }

    const sessionId = randomUUID();
    const familyId = randomUUID();
    const refresh = this.tokens.generateRefreshToken();
    const now = new Date();

    const permissions = await this.tenantDb.runInTenantTransaction(chosen.tenant_id, async (tx) => {
      await tx.refreshTokenSession.create({
        data: {
          id: sessionId,
          tenantId: chosen.tenant_id,
          userId: user.id,
          tokenHash: refresh.hash,
          familyId,
          userAgent: meta.userAgent?.slice(0, 250) ?? null,
          ipAddress: meta.ipAddress?.slice(0, 60) ?? null,
          expiresAt: refresh.expiresAt,
          lastUsedAt: now,
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
      });

      await this.audit.recordInTx(tx, {
        tenantId: chosen.tenant_id,
        actorUserId: user.id,
        action: "auth.login_succeeded",
        outcome: "SUCCESS",
        resourceType: "session",
        resourceId: sessionId,
        requestId: meta.requestId,
        metadata: { role: chosen.role_code },
      });

      return this.loadRolePermissions(tx, chosen.tenant_id, chosen.role_id);
    });

    const signed = this.tokens.signAccessToken({
      sub: user.id,
      tid: chosen.tenant_id,
      sid: sessionId,
      tv: user.tokenVersion,
      rc: chosen.role_code,
    });

    return {
      accessToken: signed.token,
      expiresInSeconds: signed.expiresInSeconds,
      rawRefreshToken: refresh.raw,
      user: { id: user.id, email: user.email, fullName: user.fullName },
      activeTenant: {
        id: chosen.tenant_id,
        slug: chosen.tenant_slug,
        name: chosen.tenant_name,
        category: chosen.tenant_category,
        country: chosen.tenant_country,
        currency: chosen.tenant_currency,
        timezone: chosen.tenant_timezone,
      },
      role: { id: chosen.role_id, code: chosen.role_code, name: chosen.role_name },
      permissions,
      memberships: this.formatMemberships(activeMemberships),
      sessionId,
    };
  }

  /**
   * Atomic refresh token rotation with:
   *  - FOR UPDATE NOWAIT lock so concurrent browser refreshes return 409 REFRESH_IN_PROGRESS
   *    without creating duplicate token chains or triggering false family revocation
   *  - Immediate family revocation + audit log on sequential replay of any already-revoked token
   */
  async refresh(rawRefreshToken: string | undefined, meta: SessionMetadata): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException("Refresh session missing");
    }

    const tokenHash = this.tokens.hashToken(rawRefreshToken);
    const lookupRows = await this.prisma.$queryRaw<RefreshLookupRow[]>`
      SELECT * FROM auth_lookup_refresh_session(${tokenHash}::varchar)
    `;
    const found = lookupRows[0];
    if (!found) {
      throw new UnauthorizedException("Invalid refresh session");
    }

    const now = new Date();
    const nextSessionId = randomUUID();
    const nextRefresh = this.tokens.generateRefreshToken();

    try {
      const outcome = await this.tenantDb.runInTenantTransaction(found.tenant_id, async (tx) => {
        const lockedRows = await tx.$queryRaw<LockedSessionRow[]>`
          SELECT id, tenant_id, user_id, family_id, replaced_by_id, expires_at, revoked_at
          FROM refresh_token_sessions
          WHERE id = ${found.id}::uuid
          FOR UPDATE NOWAIT
        `;
        const session = lockedRows[0];
        if (!session) {
          throw new UnauthorizedException("Invalid refresh session");
        }

        // Reuse detection: token was already rotated or explicitly revoked
        if (session.revoked_at !== null) {
          await tx.refreshTokenSession.updateMany({
            where: { tenantId: session.tenant_id, familyId: session.family_id, revokedAt: null },
            data: { revokedAt: now },
          });
          await this.audit.recordInTx(tx, {
            tenantId: session.tenant_id,
            actorUserId: session.user_id,
            action: "auth.refresh_reuse_detected",
            outcome: "DENIED",
            resourceType: "session_family",
            resourceId: session.family_id,
            requestId: meta.requestId,
            metadata: { replayedSessionId: session.id },
          });
          return { reuseDetected: true as const };
        }

        if (new Date(session.expires_at).getTime() <= now.getTime()) {
          await tx.refreshTokenSession.update({
            where: { id: session.id },
            data: { revokedAt: now },
          });
          return { expired: true as const };
        }

        const user = await tx.user.findUnique({ where: { id: session.user_id } });
        if (!user || user.status !== "ACTIVE") {
          await tx.refreshTokenSession.update({ where: { id: session.id }, data: { revokedAt: now } });
          return { invalidAccount: true as const };
        }

        const allMemberships = await this.loadUserMemberships(user.id);
        const activeMembership = allMemberships.find(
          (m) => m.tenant_id === session.tenant_id && m.membership_status === "ACTIVE" && m.tenant_status === "ACTIVE",
        );
        if (!activeMembership) {
          await tx.refreshTokenSession.update({ where: { id: session.id }, data: { revokedAt: now } });
          return { invalidAccount: true as const };
        }

        // Atomic rotation: revoke old token & issue successor in the same family
        await tx.refreshTokenSession.update({
          where: { id: session.id },
          data: { revokedAt: now, replacedById: nextSessionId, lastUsedAt: now },
        });

        await tx.refreshTokenSession.create({
          data: {
            id: nextSessionId,
            tenantId: session.tenant_id,
            userId: session.user_id,
            tokenHash: nextRefresh.hash,
            familyId: session.family_id,
            userAgent: meta.userAgent?.slice(0, 250) ?? null,
            ipAddress: meta.ipAddress?.slice(0, 60) ?? null,
            expiresAt: nextRefresh.expiresAt,
            lastUsedAt: now,
          },
        });

        const permissions = await this.loadRolePermissions(tx, session.tenant_id, activeMembership.role_id);
        return {
          ok: true as const,
          user,
          activeMembership,
          allMemberships,
          permissions,
        };
      });

      if ("reuseDetected" in outcome) {
        throw new UnauthorizedException("Session compromised — please sign in again");
      }
      if ("expired" in outcome || "invalidAccount" in outcome) {
        throw new UnauthorizedException("Session expired or inactive");
      }

      const signed = this.tokens.signAccessToken({
        sub: outcome.user.id,
        tid: outcome.activeMembership.tenant_id,
        sid: nextSessionId,
        tv: outcome.user.tokenVersion,
        rc: outcome.activeMembership.role_code,
      });

      return {
        accessToken: signed.token,
        expiresInSeconds: signed.expiresInSeconds,
        rawRefreshToken: nextRefresh.raw,
        user: {
          id: outcome.user.id,
          email: outcome.user.email,
          fullName: outcome.user.fullName,
        },
        activeTenant: {
          id: outcome.activeMembership.tenant_id,
          slug: outcome.activeMembership.tenant_slug,
          name: outcome.activeMembership.tenant_name,
          category: outcome.activeMembership.tenant_category,
          country: outcome.activeMembership.tenant_country,
          currency: outcome.activeMembership.tenant_currency,
          timezone: outcome.activeMembership.tenant_timezone,
        },
        role: {
          id: outcome.activeMembership.role_id,
          code: outcome.activeMembership.role_code,
          name: outcome.activeMembership.role_name,
        },
        permissions: outcome.permissions,
        memberships: this.formatMemberships(outcome.allMemberships),
        sessionId: nextSessionId,
      };
    } catch (err) {
      // PostgreSQL SQLSTATE 55P03 = lock_not_available from FOR UPDATE NOWAIT
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("55P03") || msg.toLowerCase().includes("could not obtain lock")) {
        throw new ConflictException("Refresh already in progress");
      }
      throw err;
    }
  }

  async logout(rawRefreshToken: string | undefined, meta: SessionMetadata): Promise<{ loggedOut: true }> {
    if (!rawRefreshToken) return { loggedOut: true };
    const tokenHash = this.tokens.hashToken(rawRefreshToken);
    const rows = await this.prisma.$queryRaw<RefreshLookupRow[]>`
      SELECT * FROM auth_lookup_refresh_session(${tokenHash}::varchar)
    `;
    const found = rows[0];
    if (!found) return { loggedOut: true };

    await this.tenantDb.runInTenantTransaction(found.tenant_id, async (tx) => {
      await tx.refreshTokenSession.updateMany({
        where: { id: found.id, tenantId: found.tenant_id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.recordInTx(tx, {
        tenantId: found.tenant_id,
        actorUserId: found.user_id,
        action: "auth.logout",
        outcome: "SUCCESS",
        resourceType: "session",
        resourceId: found.id,
        requestId: meta.requestId,
      });
    });

    return { loggedOut: true };
  }

  async logoutAll(auth: AuthContext, meta: SessionMetadata): Promise<{ revokedCount: number }> {
    const now = new Date();
    const memberships = await this.loadUserMemberships(auth.userId);
    let revokedCount = 0;

    // Increment token_version so every previously issued access token is immediately rejected
    await this.prisma.user.update({
      where: { id: auth.userId },
      data: { tokenVersion: { increment: 1 } },
    });

    for (const m of memberships) {
      const count = await this.tenantDb.runInTenantTransaction(m.tenant_id, async (tx) => {
        const res = await tx.refreshTokenSession.updateMany({
          where: { tenantId: m.tenant_id, userId: auth.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        if (m.tenant_id === auth.tenantId) {
          await this.audit.recordInTx(tx, {
            tenantId: m.tenant_id,
            actorUserId: auth.userId,
            action: "auth.logout_all",
            outcome: "SUCCESS",
            resourceType: "user",
            resourceId: auth.userId,
            requestId: meta.requestId,
            metadata: { revokedInActiveTenant: res.count },
          });
        }
        return res.count;
      });
      revokedCount += count;
    }

    return { revokedCount };
  }

  async getMe(auth: AuthContext) {
    const allMemberships = await this.loadUserMemberships(auth.userId);
    const active = allMemberships.find((m) => m.tenant_id === auth.tenantId);
    if (!active) {
      throw new UnauthorizedException("Active tenant membership not found");
    }

    return {
      user: {
        id: auth.userId,
        email: auth.email,
        fullName: auth.fullName,
      },
      activeTenant: {
        id: active.tenant_id,
        slug: active.tenant_slug,
        name: active.tenant_name,
        category: active.tenant_category,
        country: active.tenant_country,
        currency: active.tenant_currency,
        timezone: active.tenant_timezone,
      },
      role: {
        id: auth.roleId,
        code: auth.roleCode,
        name: auth.roleName,
      },
      permissions: auth.permissions,
      memberships: this.formatMemberships(allMemberships),
      sessionId: auth.sessionId,
    };
  }

  async listTenants(auth: AuthContext) {
    const all = await this.loadUserMemberships(auth.userId);
    return {
      activeTenantId: auth.tenantId,
      tenants: this.formatMemberships(all),
    };
  }

  async switchTenant(auth: AuthContext, dto: SwitchTenantDto, meta: SessionMetadata): Promise<AuthSessionResult> {
    const allMemberships = await this.loadUserMemberships(auth.userId);
    const target = allMemberships.find(
      (m) => m.tenant_id === dto.tenantId && m.membership_status === "ACTIVE" && m.tenant_status === "ACTIVE",
    );

    if (!target) {
      await this.audit.record({
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "auth.tenant_switch_denied",
        outcome: "DENIED",
        resourceType: "tenant",
        resourceId: dto.tenantId,
        requestId: meta.requestId,
      });
      throw new ForbiddenException("You do not have an active membership in the requested business");
    }

    const now = new Date();
    const newSessionId = randomUUID();
    const newFamilyId = randomUUID();
    const refresh = this.tokens.generateRefreshToken();

    // Revoke previous tenant session
    await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      await tx.refreshTokenSession.updateMany({
        where: { id: auth.sessionId, tenantId: auth.tenantId, userId: auth.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    // Establish new session in target tenant under target tenant RLS
    const permissions = await this.tenantDb.runInTenantTransaction(target.tenant_id, async (tx) => {
      await tx.refreshTokenSession.create({
        data: {
          id: newSessionId,
          tenantId: target.tenant_id,
          userId: auth.userId,
          tokenHash: refresh.hash,
          familyId: newFamilyId,
          userAgent: meta.userAgent?.slice(0, 250) ?? null,
          ipAddress: meta.ipAddress?.slice(0, 60) ?? null,
          expiresAt: refresh.expiresAt,
          lastUsedAt: now,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: target.tenant_id,
        actorUserId: auth.userId,
        action: "auth.tenant_switched",
        outcome: "SUCCESS",
        resourceType: "tenant",
        resourceId: target.tenant_id,
        requestId: meta.requestId,
        metadata: { fromTenantId: auth.tenantId, role: target.role_code },
      });

      return this.loadRolePermissions(tx, target.tenant_id, target.role_id);
    });

    const signed = this.tokens.signAccessToken({
      sub: auth.userId,
      tid: target.tenant_id,
      sid: newSessionId,
      tv: auth.tokenVersion,
      rc: target.role_code,
    });

    return {
      accessToken: signed.token,
      expiresInSeconds: signed.expiresInSeconds,
      rawRefreshToken: refresh.raw,
      user: { id: auth.userId, email: auth.email, fullName: auth.fullName },
      activeTenant: {
        id: target.tenant_id,
        slug: target.tenant_slug,
        name: target.tenant_name,
        category: target.tenant_category,
        country: target.tenant_country,
        currency: target.tenant_currency,
        timezone: target.tenant_timezone,
      },
      role: { id: target.role_id, code: target.role_code, name: target.role_name },
      permissions,
      memberships: this.formatMemberships(allMemberships),
      sessionId: newSessionId,
    };
  }

  async changePassword(auth: AuthContext, dto: ChangePasswordDto, meta: SessionMetadata): Promise<AuthSessionResult> {
    if (dto.newPassword !== dto.newPasswordConfirm) {
      throw new BadRequestException("New password and confirmation do not match");
    }
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException("New password must differ from current password");
    }

    const user = await this.prisma.user.findUnique({ where: { id: auth.userId } });
    if (!user) throw new UnauthorizedException("Account not found");

    const ok = await this.passwords.verify(user.passwordHash, dto.currentPassword);
    if (!ok) {
      await this.audit.record({
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "auth.password_change_failed",
        outcome: "FAILURE",
        resourceType: "user",
        resourceId: auth.userId,
        requestId: meta.requestId,
      });
      throw new UnauthorizedException("Current password is incorrect");
    }

    const newHash = await this.passwords.hash(dto.newPassword);
    const now = new Date();
    const updatedUser = await this.prisma.user.update({
      where: { id: auth.userId },
      data: {
        passwordHash: newHash,
        tokenVersion: { increment: 1 },
        passwordChangedAt: now,
      },
    });

    const memberships = await this.loadUserMemberships(auth.userId);
    for (const m of memberships) {
      await this.tenantDb.runInTenantTransaction(m.tenant_id, async (tx) => {
        await tx.refreshTokenSession.updateMany({
          where: { tenantId: m.tenant_id, userId: auth.userId, revokedAt: null },
          data: { revokedAt: now },
        });
      });
    }

    const newSessionId = randomUUID();
    const newFamilyId = randomUUID();
    const refresh = this.tokens.generateRefreshToken();

    await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      await tx.refreshTokenSession.create({
        data: {
          id: newSessionId,
          tenantId: auth.tenantId,
          userId: auth.userId,
          tokenHash: refresh.hash,
          familyId: newFamilyId,
          userAgent: meta.userAgent?.slice(0, 250) ?? null,
          ipAddress: meta.ipAddress?.slice(0, 60) ?? null,
          expiresAt: refresh.expiresAt,
          lastUsedAt: now,
        },
      });
      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "auth.password_changed",
        outcome: "SUCCESS",
        resourceType: "user",
        resourceId: auth.userId,
        requestId: meta.requestId,
      });
    });

    const active = memberships.find((m) => m.tenant_id === auth.tenantId)!;
    const signed = this.tokens.signAccessToken({
      sub: auth.userId,
      tid: auth.tenantId,
      sid: newSessionId,
      tv: updatedUser.tokenVersion,
      rc: auth.roleCode,
    });

    return {
      accessToken: signed.token,
      expiresInSeconds: signed.expiresInSeconds,
      rawRefreshToken: refresh.raw,
      user: { id: updatedUser.id, email: updatedUser.email, fullName: updatedUser.fullName },
      activeTenant: {
        id: active.tenant_id,
        slug: active.tenant_slug,
        name: active.tenant_name,
        category: active.tenant_category,
        country: active.tenant_country,
        currency: active.tenant_currency,
        timezone: active.tenant_timezone,
      },
      role: { id: auth.roleId, code: auth.roleCode, name: auth.roleName },
      permissions: auth.permissions,
      memberships: this.formatMemberships(memberships),
      sessionId: newSessionId,
    };
  }

  async listSessions(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const sessions = await tx.refreshTokenSession.findMany({
        where: {
          tenantId: auth.tenantId,
          userId: auth.userId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: {
          id: true,
          userAgent: true,
          ipAddress: true,
          createdAt: true,
          lastUsedAt: true,
          expiresAt: true,
        },
        orderBy: { createdAt: "desc" },
      });

      return sessions.map((s) => ({
        ...s,
        isCurrent: s.id === auth.sessionId,
      }));
    });
  }

  async revokeSession(auth: AuthContext, sessionId: string, meta: SessionMetadata) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const target = await tx.refreshTokenSession.findFirst({
        where: { id: sessionId, tenantId: auth.tenantId, userId: auth.userId },
      });
      if (!target) {
        throw new NotFoundException("Session not found");
      }
      if (!target.revokedAt) {
        await tx.refreshTokenSession.update({
          where: { id: target.id },
          data: { revokedAt: new Date() },
        });
      }
      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "auth.session_revoked",
        outcome: "SUCCESS",
        resourceType: "session",
        resourceId: target.id,
        requestId: meta.requestId,
        metadata: { wasCurrent: target.id === auth.sessionId },
      });
      return { revoked: true, sessionId: target.id };
    });
  }
}
