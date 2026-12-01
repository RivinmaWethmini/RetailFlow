import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import {
  CheckDuplicateCustomerQueryDto,
  CreateCustomerDto,
  CustomerAddressInputDto,
  ListCustomersQueryDto,
  RecordCustomerCreditDto,
  RecordLoyaltyEntryDto,
  UpdateCustomerAddressDto,
  UpdateCustomerDto,
} from "./dto/customers.dto";

export type CustomerSegment = "VIP" | "RETURNING" | "NEW" | "AT_RISK";

export function normalizePhoneNumber(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  if (digits.length === 10 && digits.startsWith("0")) {
    return `94${digits.slice(1)}`;
  }
  return digits;
}

export function computeCustomerSegment(stats: {
  orderCount: number;
  netSpend: number;
  lastOrderAt: Date | null;
}): CustomerSegment {
  const { orderCount, netSpend, lastOrderAt } = stats;
  if (netSpend >= 50000 || orderCount >= 5) return "VIP";
  if (orderCount >= 1 && lastOrderAt) {
    const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
    if (Date.now() - lastOrderAt.getTime() > sixtyDaysMs) {
      return "AT_RISK";
    }
  }
  if (orderCount >= 2) return "RETURNING";
  return "NEW";
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async checkDuplicate(auth: AuthContext, query: CheckDuplicateCustomerQueryDto) {
    const normPhone = normalizePhoneNumber(query.phone);
    const normEmail = query.email?.trim().toLowerCase() || null;
    if (!normPhone && !normEmail) {
      return { hasDuplicates: false, matches: [] };
    }

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const orClauses: Prisma.CustomerWhereInput[] = [];
      if (normPhone) orClauses.push({ normalizedPhone: normPhone });
      if (normEmail) orClauses.push({ email: normEmail });

      const matches = await tx.customer.findMany({
        where: {
          tenantId: auth.tenantId,
          isActive: true,
          ...(query.excludeId ? { id: { not: query.excludeId } } : {}),
          OR: orClauses,
        },
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          createdAt: true,
        },
        take: 5,
      });

      return {
        hasDuplicates: matches.length > 0,
        matches,
      };
    });
  }

  async listCustomers(auth: AuthContext, query: ListCustomersQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const search = query.search?.trim();
    const segmentFilter = query.segment && query.segment !== "ALL" ? query.segment : null;

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const normSearchPhone = search ? normalizePhoneNumber(search) : null;
      const where: Prisma.CustomerWhereInput = {
        tenantId: auth.tenantId,
        isActive: true,
        ...(search
          ? {
              OR: [
                { fullName: { contains: search, mode: "insensitive" } },
                { phone: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
                ...(normSearchPhone ? [{ normalizedPhone: { contains: normSearchPhone } }] : []),
              ],
            }
          : {}),
      };

      const customers = await tx.customer.findMany({
        where,
        include: {
          addresses: {
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
            take: 1,
          },
          orders: {
            where: { status: { not: "CANCELLED" } },
            select: {
              id: true,
              grandTotal: true,
              refundedTotal: true,
              createdAt: true,
              _count: { select: { returns: true } },
            },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      });

      const enriched = customers.map((c) => {
        const orderCount = c.orders.length;
        const netSpend = Number(
          c.orders
            .reduce((sum, o) => sum + Math.max(0, Number(o.grandTotal) - Number(o.refundedTotal)), 0)
            .toFixed(2),
        );
        const returnCount = c.orders.reduce((sum, o) => sum + o._count.returns, 0);
        const lastOrderAt = c.orders[0]?.createdAt ?? null;
        const segment = computeCustomerSegment({ orderCount, netSpend, lastOrderAt });
        const defaultAddress = c.addresses[0] ?? null;

        return {
          id: c.id,
          fullName: c.fullName,
          phone: c.phone,
          email: c.email,
          notes: c.notes,
          tags: c.tags,
          creditBalance: Number(c.creditBalance),
          loyaltyPoints: c.loyaltyPoints,
          orderCount,
          totalSpent: netSpend,
          returnCount,
          lastOrderAt,
          segment,
          defaultAddress: defaultAddress
            ? {
                id: defaultAddress.id,
                label: defaultAddress.label,
                line1: defaultAddress.line1,
                line2: defaultAddress.line2,
                city: defaultAddress.city,
                district: defaultAddress.district,
                postalCode: defaultAddress.postalCode,
                country: defaultAddress.country,
              }
            : null,
          createdAt: c.createdAt,
        };
      });

      const countsBySegment = {
        ALL: enriched.length,
        VIP: enriched.filter((c) => c.segment === "VIP").length,
        RETURNING: enriched.filter((c) => c.segment === "RETURNING").length,
        NEW: enriched.filter((c) => c.segment === "NEW").length,
        AT_RISK: enriched.filter((c) => c.segment === "AT_RISK").length,
      };

      const filtered = segmentFilter ? enriched.filter((c) => c.segment === segmentFilter) : enriched;
      const total = filtered.length;
      const start = (page - 1) * pageSize;
      const items = filtered.slice(start, start + pageSize);

      return {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        segmentCounts: countsBySegment,
        items,
      };
    });
  }

  async getCustomerDetail(auth: AuthContext, customerId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { id: customerId, tenantId: auth.tenantId },
        include: {
          addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] },
          orders: {
            include: {
              items: {
                select: {
                  id: true,
                  productName: true,
                  variantName: true,
                  sku: true,
                  quantity: true,
                  lineTotal: true,
                },
              },
              returns: {
                select: {
                  id: true,
                  returnNumber: true,
                  reason: true,
                  refundTotal: true,
                  createdAt: true,
                },
                orderBy: { createdAt: "desc" },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
        },
      });
      if (!customer) throw new NotFoundException("Customer not found.");

      const activeOrders = customer.orders.filter((o) => o.status !== "CANCELLED");
      const orderCount = activeOrders.length;
      const netSpend = Number(
        activeOrders
          .reduce((sum, o) => sum + Math.max(0, Number(o.grandTotal) - Number(o.refundedTotal)), 0)
          .toFixed(2),
      );
      const lastOrderAt = activeOrders[0]?.createdAt ?? null;
      const segment = computeCustomerSegment({ orderCount, netSpend, lastOrderAt });

      const returnsHistory = customer.orders.flatMap((o) =>
        o.returns.map((r) => ({
          id: r.id,
          returnNumber: r.returnNumber,
          orderId: o.id,
          orderNumber: o.orderNumber,
          invoiceNumber: o.invoiceNumber,
          reason: r.reason,
          refundTotal: Number(r.refundTotal),
          createdAt: r.createdAt,
        })),
      );

      return {
        id: customer.id,
        fullName: customer.fullName,
        phone: customer.phone,
        email: customer.email,
        notes: customer.notes,
        tags: customer.tags,
        creditBalance: Number(customer.creditBalance),
        loyaltyPoints: customer.loyaltyPoints,
        isActive: customer.isActive,
        orderCount,
        totalSpent: netSpend,
        returnCount: returnsHistory.length,
        lastOrderAt,
        segment,
        createdAt: customer.createdAt,
        updatedAt: customer.updatedAt,
        addresses: customer.addresses.map((a) => ({
          id: a.id,
          label: a.label,
          recipientName: a.recipientName,
          phone: a.phone,
          line1: a.line1,
          line2: a.line2,
          city: a.city,
          district: a.district,
          postalCode: a.postalCode,
          country: a.country,
          isDefault: a.isDefault,
        })),
        orders: customer.orders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          invoiceNumber: o.invoiceNumber,
          channel: o.channel,
          status: o.status,
          paymentStatus: o.paymentStatus,
          fulfillmentStatus: o.fulfillmentStatus,
          currency: o.currency,
          grandTotal: Number(o.grandTotal),
          refundedTotal: Number(o.refundedTotal),
          itemCount: o.items.reduce((s, i) => s + i.quantity, 0),
          createdAt: o.createdAt,
        })),
        returns: returnsHistory,
      };
    });
  }

  async createCustomer(auth: AuthContext, dto: CreateCustomerDto, requestId?: string) {
    const normPhone = normalizePhoneNumber(dto.phone);
    const normEmail = dto.email?.trim().toLowerCase() || null;

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      if (!dto.allowDuplicate && (normPhone || normEmail)) {
        const orClauses: Prisma.CustomerWhereInput[] = [];
        if (normPhone) orClauses.push({ normalizedPhone: normPhone });
        if (normEmail) orClauses.push({ email: normEmail });

        const dup = await tx.customer.findFirst({
          where: { tenantId: auth.tenantId, isActive: true, OR: orClauses },
          select: { id: true, fullName: true, phone: true, email: true },
        });
        if (dup) {
          throw new ConflictException(
            `A customer with matching contact details already exists (${dup.fullName}). Review the existing profile or confirm creating a separate record.`,
          );
        }
      }

      const customerId = randomUUID();
      const created = await tx.customer.create({
        data: {
          id: customerId,
          tenantId: auth.tenantId,
          fullName: dto.fullName,
          phone: dto.phone?.trim() || null,
          normalizedPhone: normPhone,
          email: normEmail,
          notes: dto.notes?.trim() || null,
          tags: (dto.tags ?? []).map((t) => t.trim()).filter(Boolean),
        },
      });

      let createdAddress = null;
      if (dto.address) {
        createdAddress = await tx.customerAddress.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            customerId: created.id,
            label: dto.address.label || "Home",
            recipientName: dto.address.recipientName || created.fullName,
            phone: dto.address.phone || created.phone,
            line1: dto.address.line1,
            line2: dto.address.line2 || null,
            city: dto.address.city,
            district: dto.address.district || null,
            postalCode: dto.address.postalCode || null,
            country: dto.address.country || "Sri Lanka",
            isDefault: true,
          },
        });
      }

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "customers.created",
        resourceType: "customer",
        resourceId: created.id,
        requestId,
        metadata: { fullName: created.fullName },
      });

      return {
        id: created.id,
        fullName: created.fullName,
        phone: created.phone,
        email: created.email,
        notes: created.notes,
        tags: created.tags,
        creditBalance: Number(created.creditBalance),
        loyaltyPoints: created.loyaltyPoints,
        segment: "NEW" as const,
        addresses: createdAddress ? [createdAddress] : [],
        createdAt: created.createdAt,
      };
    });
  }

  async updateCustomer(auth: AuthContext, customerId: string, dto: UpdateCustomerDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.customer.findFirst({
        where: { id: customerId, tenantId: auth.tenantId },
      });
      if (!existing) throw new NotFoundException("Customer not found.");

      const nextPhone = dto.phone !== undefined ? dto.phone.trim() || null : existing.phone;
      const nextNormPhone = dto.phone !== undefined ? normalizePhoneNumber(nextPhone) : existing.normalizedPhone;
      const nextEmail = dto.email !== undefined ? dto.email.trim().toLowerCase() || null : existing.email;

      if (!dto.allowDuplicate && (nextNormPhone || nextEmail)) {
        const orClauses: Prisma.CustomerWhereInput[] = [];
        if (nextNormPhone) orClauses.push({ normalizedPhone: nextNormPhone });
        if (nextEmail) orClauses.push({ email: nextEmail });
        const dup = await tx.customer.findFirst({
          where: {
            tenantId: auth.tenantId,
            isActive: true,
            id: { not: customerId },
            OR: orClauses,
          },
          select: { fullName: true },
        });
        if (dup) {
          throw new ConflictException(`Another customer (${dup.fullName}) already uses this phone or email.`);
        }
      }

      const updated = await tx.customer.update({
        where: { id: customerId },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
          ...(dto.phone !== undefined ? { phone: nextPhone, normalizedPhone: nextNormPhone } : {}),
          ...(dto.email !== undefined ? { email: nextEmail } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
          ...(dto.tags !== undefined ? { tags: dto.tags.map((t) => t.trim()).filter(Boolean) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "customers.updated",
        resourceType: "customer",
        resourceId: updated.id,
        requestId,
        metadata: { fullName: updated.fullName },
      });

      return {
        id: updated.id,
        fullName: updated.fullName,
        phone: updated.phone,
        email: updated.email,
        notes: updated.notes,
        tags: updated.tags,
        isActive: updated.isActive,
        updatedAt: updated.updatedAt,
      };
    });
  }

  async addAddress(auth: AuthContext, customerId: string, dto: CustomerAddressInputDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { id: customerId, tenantId: auth.tenantId },
        include: { _count: { select: { addresses: true } } },
      });
      if (!customer) throw new NotFoundException("Customer not found.");

      const makeDefault = dto.isDefault ?? customer._count.addresses === 0;
      if (makeDefault) {
        await tx.customerAddress.updateMany({
          where: { tenantId: auth.tenantId, customerId },
          data: { isDefault: false },
        });
      }

      return tx.customerAddress.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          customerId,
          label: dto.label || "Home",
          recipientName: dto.recipientName || customer.fullName,
          phone: dto.phone || customer.phone,
          line1: dto.line1,
          line2: dto.line2 || null,
          city: dto.city,
          district: dto.district || null,
          postalCode: dto.postalCode || null,
          country: dto.country || "Sri Lanka",
          isDefault: makeDefault,
        },
      });
    });
  }

  async updateAddress(auth: AuthContext, customerId: string, addressId: string, dto: UpdateCustomerAddressDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, customerId, tenantId: auth.tenantId },
      });
      if (!existing) throw new NotFoundException("Delivery address not found.");

      if (dto.isDefault) {
        await tx.customerAddress.updateMany({
          where: { tenantId: auth.tenantId, customerId, id: { not: addressId } },
          data: { isDefault: false },
        });
      }

      return tx.customerAddress.update({
        where: { id: addressId },
        data: {
          ...(dto.label !== undefined ? { label: dto.label } : {}),
          ...(dto.recipientName !== undefined ? { recipientName: dto.recipientName || null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone || null } : {}),
          ...(dto.line1 !== undefined ? { line1: dto.line1 } : {}),
          ...(dto.line2 !== undefined ? { line2: dto.line2 || null } : {}),
          ...(dto.city !== undefined ? { city: dto.city } : {}),
          ...(dto.district !== undefined ? { district: dto.district || null } : {}),
          ...(dto.postalCode !== undefined ? { postalCode: dto.postalCode || null } : {}),
          ...(dto.country !== undefined ? { country: dto.country } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
        },
      });
    });
  }

  async deleteAddress(auth: AuthContext, customerId: string, addressId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, customerId, tenantId: auth.tenantId },
      });
      if (!existing) throw new NotFoundException("Delivery address not found.");

      const usedByOrder = await tx.salesOrder.count({
        where: { tenantId: auth.tenantId, shippingAddressId: addressId },
      });
      if (usedByOrder > 0) {
        throw new BadRequestException("This address is referenced by existing orders and cannot be deleted.");
      }

      await tx.customerAddress.delete({ where: { id: addressId } });
      return { id: addressId, deleted: true };
    });
  }

  /* ------------------------------------- Customer Credit & Loyalty Ledgers */
  async listCreditEntries(auth: AuthContext, customerId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { id: customerId, tenantId: auth.tenantId },
        select: { id: true, creditBalance: true },
      });
      if (!customer) throw new NotFoundException("Customer not found.");
      const entries = await tx.customerCreditEntry.findMany({
        where: { tenantId: auth.tenantId, customerId },
        include: { actor: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      return {
        creditBalance: Number(customer.creditBalance),
        entries: entries.map((e) => ({
          id: e.id,
          entryType: e.entryType,
          amountDelta: Number(e.amountDelta),
          balanceAfter: Number(e.balanceAfter),
          reason: e.reason,
          referenceId: e.referenceId,
          actorName: e.actor?.fullName ?? null,
          createdAt: e.createdAt,
        })),
      };
    });
  }

  async recordCreditEntry(auth: AuthContext, customerId: string, dto: RecordCustomerCreditDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; credit_balance: Prisma.Decimal }>>`
        SELECT id, credit_balance
        FROM "customers"
        WHERE "tenant_id" = ${auth.tenantId}::uuid AND "id" = ${customerId}::uuid
        FOR UPDATE
      `;
      const customer = rows[0];
      if (!customer) throw new NotFoundException("Customer not found.");

      const currentCents = Math.round(Number(customer.credit_balance) * 100);
      const deltaCents =
        dto.entryType === "CREDIT_USED"
          ? -Math.round(dto.amount * 100)
          : Math.round(dto.amount * 100);
      const nextCents = currentCents + deltaCents;
      if (nextCents < 0) {
        throw new BadRequestException("Insufficient store credit balance for this redemption.");
      }

      const nextBalance = Number((nextCents / 100).toFixed(2));
      await tx.customer.update({
        where: { id: customerId },
        data: { creditBalance: nextBalance },
      });

      const entry = await tx.customerCreditEntry.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          customerId,
          entryType: dto.entryType,
          amountDelta: Number((deltaCents / 100).toFixed(2)),
          balanceAfter: nextBalance,
          reason: dto.reason,
          referenceId: dto.referenceId?.trim() || null,
          actorUserId: auth.userId,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "customers.credit_recorded",
        resourceType: "customer_credit_entry",
        resourceId: entry.id,
        requestId,
        metadata: { customerId, entryType: dto.entryType, amountDelta: Number(entry.amountDelta) },
      });

      return {
        entryId: entry.id,
        creditBalance: nextBalance,
        amountDelta: Number(entry.amountDelta),
      };
    });
  }

  async listLoyaltyEntries(auth: AuthContext, customerId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { id: customerId, tenantId: auth.tenantId },
        select: { id: true, loyaltyPoints: true },
      });
      if (!customer) throw new NotFoundException("Customer not found.");
      const entries = await tx.loyaltyLedgerEntry.findMany({
        where: { tenantId: auth.tenantId, customerId },
        include: { actor: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      return {
        loyaltyPoints: customer.loyaltyPoints,
        entries: entries.map((e) => ({
          id: e.id,
          entryType: e.entryType,
          pointsDelta: e.pointsDelta,
          balanceAfter: e.balanceAfter,
          reason: e.reason,
          referenceId: e.referenceId,
          actorName: e.actor?.fullName ?? null,
          createdAt: e.createdAt,
        })),
      };
    });
  }

  async recordLoyaltyEntry(auth: AuthContext, customerId: string, dto: RecordLoyaltyEntryDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; loyalty_points: number }>>`
        SELECT id, loyalty_points
        FROM "customers"
        WHERE "tenant_id" = ${auth.tenantId}::uuid AND "id" = ${customerId}::uuid
        FOR UPDATE
      `;
      const customer = rows[0];
      if (!customer) throw new NotFoundException("Customer not found.");

      const delta = dto.entryType === "REDEEMED" ? -dto.points : dto.points;
      const nextPoints = customer.loyalty_points + delta;
      if (nextPoints < 0) {
        throw new BadRequestException("Insufficient loyalty points balance for this redemption.");
      }

      await tx.customer.update({
        where: { id: customerId },
        data: { loyaltyPoints: nextPoints },
      });

      const entry = await tx.loyaltyLedgerEntry.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          customerId,
          entryType: dto.entryType,
          pointsDelta: delta,
          balanceAfter: nextPoints,
          reason: dto.reason,
          referenceId: dto.referenceId?.trim() || null,
          actorUserId: auth.userId,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "customers.loyalty_recorded",
        resourceType: "loyalty_ledger_entry",
        resourceId: entry.id,
        requestId,
        metadata: { customerId, entryType: dto.entryType, pointsDelta: delta },
      });

      return {
        entryId: entry.id,
        loyaltyPoints: nextPoints,
        pointsDelta: delta,
      };
    });
  }
}
