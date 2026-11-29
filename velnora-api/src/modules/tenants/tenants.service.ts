import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { TenantDbService } from "../../database/tenant-db.service";
import type { AuthContext } from "../auth/auth.types";
import { AuditService } from "../auth/services/audit.service";
import { UpdateMemberRoleDto, UpdateTenantSettingsDto } from "./dto/tenants.dto";

@Injectable()
export class TenantsService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async getCurrentTenant(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: auth.tenantId },
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          category: true,
          country: true,
          currency: true,
          timezone: true,
          locale: true,
          taxRate: true,
          taxLabel: true,
          lowStockThreshold: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (!tenant) throw new NotFoundException("Business workspace not found");
      return {
        ...tenant,
        taxRate: Number(tenant.taxRate),
      };
    });
  }

  async updateCurrentTenant(auth: AuthContext, dto: UpdateTenantSettingsDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const updated = await tx.tenant.update({
        where: { id: auth.tenantId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.country !== undefined ? { country: dto.country.trim() } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency.trim().toUpperCase() } : {}),
          ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() } : {}),
          ...(dto.taxRate !== undefined ? { taxRate: dto.taxRate } : {}),
          ...(dto.taxLabel !== undefined ? { taxLabel: dto.taxLabel.trim() } : {}),
          ...(dto.lowStockThreshold !== undefined ? { lowStockThreshold: dto.lowStockThreshold } : {}),
        },
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          category: true,
          country: true,
          currency: true,
          timezone: true,
          locale: true,
          taxRate: true,
          taxLabel: true,
          lowStockThreshold: true,
          updatedAt: true,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "business.settings_updated",
        outcome: "SUCCESS",
        resourceType: "tenant",
        resourceId: auth.tenantId,
        requestId,
        metadata: { updatedFields: Object.keys(dto) },
      });

      return {
        ...updated,
        taxRate: Number(updated.taxRate),
      };
    });
  }

  async listMembersAndRoles(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [memberships, roles] = await Promise.all([
        tx.tenantMembership.findMany({
          where: { tenantId: auth.tenantId },
          include: {
            user: { select: { id: true, email: true, fullName: true, status: true } },
            role: { select: { id: true, code: true, name: true } },
          },
          orderBy: { createdAt: "asc" },
        }),
        tx.role.findMany({
          where: { tenantId: auth.tenantId },
          include: {
            rolePermissions: {
              include: { permission: { select: { code: true } } },
            },
          },
          orderBy: { code: "asc" },
        }),
      ]);

      return {
        members: memberships.map((m) => ({
          membershipId: m.id,
          status: m.status,
          user: m.user,
          role: m.role,
          createdAt: m.createdAt,
        })),
        roles: roles.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          description: r.description,
          isSystem: r.isSystem,
          permissions: r.rolePermissions.map((rp) => rp.permission.code).sort(),
        })),
      };
    });
  }

  /**
   * Updates a member's role within the current tenant while enforcing:
   *  1. Target membership & role belong to auth.tenantId (RLS + explicit check).
   *  2. Privilege-escalation prevention: caller cannot assign a role containing permissions
   *     the caller does not themselves hold.
   *  3. Last-owner protection: cannot demote the final active Owner of a business.
   */
  async updateMemberRole(
    auth: AuthContext,
    membershipId: string,
    dto: UpdateMemberRoleDto,
    requestId?: string,
  ) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const membership = await tx.tenantMembership.findFirst({
        where: { id: membershipId, tenantId: auth.tenantId },
        include: { role: true },
      });
      if (!membership) {
        throw new NotFoundException("Workspace member not found");
      }

      const targetRole = await tx.role.findFirst({
        where: { id: dto.roleId, tenantId: auth.tenantId },
        include: {
          rolePermissions: { include: { permission: { select: { code: true } } } },
        },
      });
      if (!targetRole) {
        throw new NotFoundException("Target role not found in this business");
      }

      // Privilege escalation prevention: caller must hold every permission in targetRole
      const callerPerms = new Set<string>(auth.permissions);
      const targetPerms = targetRole.rolePermissions.map((rp) => rp.permission.code);
      const disallowed = targetPerms.filter((p) => !callerPerms.has(p));
      if (disallowed.length > 0) {
        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "rbac.privilege_escalation_blocked",
          outcome: "DENIED",
          resourceType: "tenant_membership",
          resourceId: membershipId,
          requestId,
          metadata: { targetRoleCode: targetRole.code },
        });
        throw new ForbiddenException("You cannot grant permissions that you do not possess");
      }

      // Last-owner protection
      if (membership.role.code === "owner" && targetRole.code !== "owner") {
        const activeOwners = await tx.tenantMembership.count({
          where: {
            tenantId: auth.tenantId,
            status: "ACTIVE",
            role: { code: "owner" },
          },
        });
        if (activeOwners <= 1) {
          throw new BadRequestException("Cannot demote the final active owner of this business");
        }
      }

      const updated = await tx.tenantMembership.update({
        where: { id: membership.id },
        data: { roleId: targetRole.id },
        include: { role: { select: { id: true, code: true, name: true } } },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "rbac.member_role_changed",
        outcome: "SUCCESS",
        resourceType: "tenant_membership",
        resourceId: membership.id,
        requestId,
        metadata: {
          previousRole: membership.role.code,
          newRole: targetRole.code,
        },
      });

      return {
        membershipId: updated.id,
        role: updated.role,
      };
    });
  }

  async listAuditLogs(auth: AuthContext, limit = 50) {
    const safeLimit = Math.min(100, Math.max(1, limit));
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      return tx.auditLog.findMany({
        where: { tenantId: auth.tenantId },
        orderBy: { createdAt: "desc" },
        take: safeLimit,
        select: {
          id: true,
          action: true,
          outcome: true,
          resourceType: true,
          resourceId: true,
          requestId: true,
          metadata: true,
          createdAt: true,
          actor: { select: { id: true, fullName: true, email: true } },
        },
      });
    });
  }
}
