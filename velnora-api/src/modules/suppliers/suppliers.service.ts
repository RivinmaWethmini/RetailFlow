import { randomBytes, randomUUID } from "node:crypto";
import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import { CreateSupplierDto, ListSuppliersQueryDto, UpdateSupplierDto } from "./dto/suppliers.dto";

@Injectable()
export class SuppliersService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext, query: ListSuppliersQueryDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const search = query.search?.trim();
      const suppliers = await tx.supplier.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(query.includeInactive ? {} : { isActive: true }),
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: "insensitive" } },
                  { code: { contains: search, mode: "insensitive" } },
                  { contactName: { contains: search, mode: "insensitive" } },
                  { email: { contains: search, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        include: {
          _count: { select: { products: true } },
        },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
      });

      return suppliers.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        contactName: s.contactName,
        email: s.email,
        phone: s.phone,
        address: s.address,
        paymentTermsDays: s.paymentTermsDays,
        leadTimeDays: s.leadTimeDays,
        notes: s.notes,
        isActive: s.isActive,
        productCount: s._count.products,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      }));
    });
  }

  async getById(auth: AuthContext, id: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id, tenantId: auth.tenantId },
        include: { _count: { select: { products: true, stockMovements: true } } },
      });
      if (!supplier) throw new NotFoundException("Supplier not found");
      return {
        ...supplier,
        productCount: supplier._count.products,
        movementCount: supplier._count.stockMovements,
      };
    });
  }

  async create(auth: AuthContext, dto: CreateSupplierDto, requestId?: string) {
    const code =
      dto.code ??
      `SUP-${dto.name.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 4) || "VND"}-${randomBytes(2).toString("hex").toUpperCase()}`;

    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        const created = await tx.supplier.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            code,
            name: dto.name,
            contactName: dto.contactName?.trim() || null,
            email: dto.email ?? null,
            phone: dto.phone?.trim() || null,
            address: dto.address?.trim() || null,
            paymentTermsDays: dto.paymentTermsDays ?? 30,
            leadTimeDays: dto.leadTimeDays ?? 7,
            notes: dto.notes?.trim() || null,
          },
        });

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "supplier.created",
          resourceType: "supplier",
          resourceId: created.id,
          requestId,
          metadata: { code: created.code, name: created.name },
        });

        return created;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException(`Supplier code "${code}" already exists in this business`);
      }
      throw err;
    }
  }

  async update(auth: AuthContext, id: string, dto: UpdateSupplierDto, requestId?: string) {
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        const existing = await tx.supplier.findFirst({ where: { id, tenantId: auth.tenantId } });
        if (!existing) throw new NotFoundException("Supplier not found");

        const updated = await tx.supplier.update({
          where: { id },
          data: {
            ...(dto.code !== undefined ? { code: dto.code } : {}),
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.contactName !== undefined ? { contactName: dto.contactName.trim() || null } : {}),
            ...(dto.email !== undefined ? { email: dto.email || null } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
            ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
            ...(dto.paymentTermsDays !== undefined ? { paymentTermsDays: dto.paymentTermsDays } : {}),
            ...(dto.leadTimeDays !== undefined ? { leadTimeDays: dto.leadTimeDays } : {}),
            ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "supplier.updated",
          resourceType: "supplier",
          resourceId: updated.id,
          requestId,
          metadata: { fields: Object.keys(dto) },
        });

        return updated;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("Supplier code already exists in this business");
      }
      throw err;
    }
  }

  async deactivateOrDelete(auth: AuthContext, id: string, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.supplier.findFirst({
        where: { id, tenantId: auth.tenantId },
        include: { _count: { select: { products: true, stockMovements: true } } },
      });
      if (!existing) throw new NotFoundException("Supplier not found");

      if (existing._count.products > 0 || existing._count.stockMovements > 0) {
        const deactivated = await tx.supplier.update({
          where: { id },
          data: { isActive: false },
        });
        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "supplier.deactivated",
          resourceType: "supplier",
          resourceId: id,
          requestId,
          metadata: { reason: "linked_records_preserved" },
        });
        return { id: deactivated.id, archived: true };
      }

      await tx.supplier.delete({ where: { id } });
      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "supplier.deleted",
        resourceType: "supplier",
        resourceId: id,
        requestId,
      });
      return { id, archived: false, deleted: true };
    });
  }
}
