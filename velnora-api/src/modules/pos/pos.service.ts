import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PaymentMethod, Prisma, StockMovementType } from "@prisma/client";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import {
  CashMovementDto,
  CheckoutDto,
  CloseShiftDto,
  OpenShiftDto,
  SuspendCartDto,
} from "./dto/pos.dto";

/** Exact integer minor-unit arithmetic (cents) — eliminates binary floating-point rounding drift. */
function toCents(val: number | Prisma.Decimal): number {
  return Math.round(Number(val) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

interface LockedTenantPolicyRow {
  id: string;
  currency: string;
  tax_rate: Prisma.Decimal;
  max_cashier_discount_pct: Prisma.Decimal;
  min_margin_pct: Prisma.Decimal;
  invoice_prefix: string;
  next_invoice_seq: number;
}

interface LockedBalanceRow {
  id: string;
  on_hand: number;
  reserved: number;
}

@Injectable()
export class PosService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  /* --------------------------------------------------- Registers & Shifts */
  async listRegisters(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      let registers = await tx.cashRegister.findMany({
        where: { tenantId: auth.tenantId, isActive: true },
        include: {
          location: { select: { id: true, code: true, name: true } },
          shifts: {
            where: { status: "OPEN" },
            include: { cashier: { select: { id: true, fullName: true } } },
            take: 1,
          },
        },
        orderBy: { code: "asc" },
      });

      // Ensure at least one register exists for any tenant
      if (registers.length === 0) {
        const defaultLoc = await tx.inventoryLocation.findFirst({
          where: { tenantId: auth.tenantId, isActive: true },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        });
        if (defaultLoc) {
          await tx.cashRegister.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              locationId: defaultLoc.id,
              code: "REG-01",
              name: "Main Counter",
              isActive: true,
            },
          });
          registers = await tx.cashRegister.findMany({
            where: { tenantId: auth.tenantId, isActive: true },
            include: {
              location: { select: { id: true, code: true, name: true } },
              shifts: {
                where: { status: "OPEN" },
                include: { cashier: { select: { id: true, fullName: true } } },
                take: 1,
              },
            },
            orderBy: { code: "asc" },
          });
        }
      }

      return registers.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        location: r.location,
        activeShift: r.shifts[0]
          ? {
              id: r.shifts[0].id,
              openedAt: r.shifts[0].openedAt,
              openingCash: Number(r.shifts[0].openingCash),
              expectedCash: Number(r.shifts[0].expectedCash),
              cashierName: r.shifts[0].cashier.fullName,
            }
          : null,
      }));
    });
  }

  async getActiveShift(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shift = await tx.cashierShift.findFirst({
        where: { tenantId: auth.tenantId, status: "OPEN" },
        include: {
          register: { select: { id: true, code: true, name: true } },
          location: { select: { id: true, code: true, name: true } },
          cashier: { select: { id: true, fullName: true } },
          cashMovements: { orderBy: { createdAt: "desc" }, take: 50 },
        },
        orderBy: { openedAt: "desc" },
      });
      if (!shift) return null;
      return {
        id: shift.id,
        status: shift.status,
        register: shift.register,
        location: shift.location,
        cashier: shift.cashier,
        openingCash: Number(shift.openingCash),
        expectedCash: Number(shift.expectedCash),
        openedAt: shift.openedAt,
        notes: shift.notes,
        cashMovements: shift.cashMovements.map((m) => ({
          id: m.id,
          movementType: m.movementType,
          amount: Number(m.amount),
          reason: m.reason,
          createdAt: m.createdAt,
        })),
      };
    });
  }

  async listShifts(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shifts = await tx.cashierShift.findMany({
        where: { tenantId: auth.tenantId },
        include: {
          register: { select: { id: true, code: true, name: true } },
          cashier: { select: { id: true, fullName: true } },
          _count: { select: { salesOrders: true } },
        },
        orderBy: { openedAt: "desc" },
        take: 30,
      });
      return shifts.map((s) => ({
        id: s.id,
        status: s.status,
        register: s.register,
        cashierName: s.cashier.fullName,
        orderCount: s._count.salesOrders,
        openingCash: Number(s.openingCash),
        expectedCash: Number(s.expectedCash),
        actualCash: s.actualCash !== null ? Number(s.actualCash) : null,
        variance: s.variance !== null ? Number(s.variance) : null,
        openedAt: s.openedAt,
        closedAt: s.closedAt,
        notes: s.notes,
      }));
    });
  }

  async openShift(auth: AuthContext, dto: OpenShiftDto, requestId?: string) {
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        const register = await tx.cashRegister.findFirst({
          where: { id: dto.registerId, tenantId: auth.tenantId, isActive: true },
        });
        if (!register) throw new NotFoundException("Cash register not found.");

        const existingOpen = await tx.cashierShift.findFirst({
          where: { tenantId: auth.tenantId, registerId: register.id, status: "OPEN" },
        });
        if (existingOpen) {
          throw new ConflictException("A shift is already open on this register. Close it before opening a new one.");
        }

        const shift = await tx.cashierShift.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            registerId: register.id,
            locationId: register.locationId,
            cashierUserId: auth.userId,
            status: "OPEN",
            openingCash: dto.openingCash,
            expectedCash: dto.openingCash,
            notes: dto.notes?.trim() || null,
          },
          include: {
            register: { select: { id: true, code: true, name: true } },
            location: { select: { id: true, code: true, name: true } },
          },
        });

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "pos.shift_opened",
          resourceType: "cashier_shift",
          resourceId: shift.id,
          requestId,
          metadata: { registerCode: register.code, openingCash: dto.openingCash },
        });

        return {
          id: shift.id,
          status: shift.status,
          register: shift.register,
          location: shift.location,
          openingCash: Number(shift.openingCash),
          expectedCash: Number(shift.expectedCash),
          openedAt: shift.openedAt,
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("A shift is already open on this register.");
      }
      throw err;
    }
  }

  async recordCashMovement(auth: AuthContext, shiftId: string, dto: CashMovementDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shift = await tx.cashierShift.findFirst({
        where: { id: shiftId, tenantId: auth.tenantId, status: "OPEN" },
      });
      if (!shift) throw new NotFoundException("Open cashier shift not found.");

      const deltaCents = dto.movementType === "CASH_IN" ? toCents(dto.amount) : -toCents(dto.amount);
      const nextExpectedCents = toCents(shift.expectedCash) + deltaCents;
      if (nextExpectedCents < 0) {
        throw new BadRequestException("Cash out amount exceeds expected cash in the drawer.");
      }

      const mov = await tx.cashMovement.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          shiftId: shift.id,
          movementType: dto.movementType,
          amount: dto.amount,
          reason: dto.reason,
          actorUserId: auth.userId,
        },
      });

      await tx.cashierShift.update({
        where: { id: shift.id },
        data: { expectedCash: fromCents(nextExpectedCents) },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "pos.cash_movement",
        resourceType: "cash_movement",
        resourceId: mov.id,
        requestId,
        metadata: { shiftId, movementType: dto.movementType, amount: dto.amount },
      });

      return {
        id: mov.id,
        movementType: mov.movementType,
        amount: Number(mov.amount),
        expectedCash: fromCents(nextExpectedCents),
      };
    });
  }

  async closeShift(auth: AuthContext, shiftId: string, dto: CloseShiftDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shift = await tx.cashierShift.findFirst({
        where: { id: shiftId, tenantId: auth.tenantId, status: "OPEN" },
      });
      if (!shift) throw new NotFoundException("Open cashier shift not found.");

      const expectedCents = toCents(shift.expectedCash);
      const actualCents = toCents(dto.actualCash);
      const varianceCents = actualCents - expectedCents;

      const closed = await tx.cashierShift.update({
        where: { id: shift.id },
        data: {
          status: "CLOSED",
          actualCash: fromCents(actualCents),
          variance: fromCents(varianceCents),
          closedAt: new Date(),
          notes: dto.notes?.trim() || shift.notes,
          reviewedByUserId: auth.permissions.includes("reports.profit") ? auth.userId : null,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "pos.shift_closed",
        resourceType: "cashier_shift",
        resourceId: shift.id,
        requestId,
        metadata: {
          expectedCash: fromCents(expectedCents),
          actualCash: fromCents(actualCents),
          variance: fromCents(varianceCents),
        },
      });

      return {
        id: closed.id,
        status: closed.status,
        openingCash: Number(closed.openingCash),
        expectedCash: Number(closed.expectedCash),
        actualCash: Number(closed.actualCash),
        variance: Number(closed.variance),
        closedAt: closed.closedAt,
      };
    });
  }

  /* ------------------------------------------------------- Suspended Carts */
  async listSuspendedCarts(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const now = new Date();
      // Clean expired carts lazily
      await tx.suspendedCart.deleteMany({
        where: { tenantId: auth.tenantId, expiresAt: { lt: now } },
      });
      const carts = await tx.suspendedCart.findMany({
        where: { tenantId: auth.tenantId },
        include: {
          cashier: { select: { id: true, fullName: true } },
          location: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      });
      return carts.map((c) => ({
        id: c.id,
        label: c.label,
        customerName: c.customerName,
        locationId: c.locationId,
        locationName: c.location.name,
        cashierName: c.cashier.fullName,
        discountAmount: Number(c.discountAmount),
        items: c.itemsJson,
        notes: c.notes,
        createdAt: c.createdAt,
        expiresAt: c.expiresAt,
      }));
    });
  }

  async suspendCart(auth: AuthContext, dto: SuspendCartDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const count = await tx.suspendedCart.count({ where: { tenantId: auth.tenantId } });
      if (count >= 50) {
        throw new BadRequestException("Too many held carts. Please resume or clear older held carts first.");
      }
      const location = await tx.inventoryLocation.findFirst({
        where: { id: dto.locationId, tenantId: auth.tenantId, isActive: true },
      });
      if (!location) throw new NotFoundException("Location not found.");

      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const created = await tx.suspendedCart.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          locationId: location.id,
          cashierUserId: auth.userId,
          label: dto.label,
          customerName: dto.customerName?.trim() || null,
          itemsJson: dto.items as unknown as Prisma.InputJsonValue,
          discountAmount: dto.discountAmount ?? 0,
          notes: dto.notes?.trim() || null,
          expiresAt,
        },
      });
      return { id: created.id, label: created.label, expiresAt: created.expiresAt };
    });
  }

  async resumeSuspendedCart(auth: AuthContext, cartId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const cart = await tx.suspendedCart.findFirst({
        where: { id: cartId, tenantId: auth.tenantId },
      });
      if (!cart) throw new NotFoundException("Held cart not found or expired.");

      const rawItems = (Array.isArray(cart.itemsJson) ? cart.itemsJson : []) as Array<{
        variantId: string;
        quantity: number;
        lineDiscount?: number;
      }>;
      const variantIds = rawItems.map((i) => i.variantId);
      const variants = await tx.productVariant.findMany({
        where: { tenantId: auth.tenantId, id: { in: variantIds }, isActive: true },
        include: {
          product: { select: { id: true, name: true, status: true, trackInventory: true } },
          inventoryBalances: { where: { locationId: cart.locationId }, select: { onHand: true, reserved: true } },
        },
      });
      const vMap = new Map(variants.map((v) => [v.id, v]));

      const revalidatedItems = [];
      const warnings: string[] = [];
      for (const item of rawItems) {
        const v = vMap.get(item.variantId);
        if (!v || v.product.status !== "ACTIVE") {
          warnings.push("An unavailable item was removed from the held cart.");
          continue;
        }
        const avail = v.inventoryBalances[0]
          ? Math.max(v.inventoryBalances[0].onHand - v.inventoryBalances[0].reserved, 0)
          : 0;
        const qty = v.product.trackInventory ? Math.min(item.quantity, avail) : item.quantity;
        if (v.product.trackInventory && qty < item.quantity) {
          warnings.push(`Stock for ${v.product.name} (${v.name}) changed; quantity adjusted to ${qty}.`);
        }
        if (qty > 0) {
          revalidatedItems.push({
            variantId: v.id,
            sku: v.sku,
            productName: v.product.name,
            variantName: v.name,
            unitPrice: Number(v.promotionalPrice ?? v.sellingPrice),
            available: avail,
            quantity: qty,
            lineDiscount: item.lineDiscount ?? 0,
          });
        }
      }

      await tx.suspendedCart.delete({ where: { id: cart.id } });
      return {
        label: cart.label,
        locationId: cart.locationId,
        customerName: cart.customerName,
        discountAmount: Number(cart.discountAmount),
        notes: cart.notes,
        items: revalidatedItems,
        warnings,
      };
    });
  }

  async deleteSuspendedCart(auth: AuthContext, cartId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.suspendedCart.findFirst({ where: { id: cartId, tenantId: auth.tenantId } });
      if (!existing) throw new NotFoundException("Held cart not found.");
      await tx.suspendedCart.delete({ where: { id: cartId } });
      return { id: cartId, deleted: true };
    });
  }

  /* ------------------------------------------------ Atomic Checkout Engine */
  async checkout(auth: AuthContext, dto: CheckoutDto, requestId?: string) {
    const canonicalHash = hashPayload({
      locationId: dto.locationId,
      shiftId: dto.shiftId ?? null,
      orderDiscount: dto.orderDiscount ?? 0,
      lines: dto.lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        lineDiscount: l.lineDiscount ?? 0,
        overrideUnitPrice: l.overrideUnitPrice ?? null,
      })),
      payments: dto.payments.map((p) => ({
        method: p.method,
        amount: p.amount,
      })),
    });

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      // 1. Check tenant-scoped idempotency record
      const existingIdem = await tx.checkoutIdempotencyRecord.findUnique({
        where: {
          tenantId_idempotencyKey: { tenantId: auth.tenantId, idempotencyKey: dto.idempotencyKey },
        },
      });
      if (existingIdem) {
        if (existingIdem.requestHash !== canonicalHash) {
          throw new ConflictException("This checkout key was already used with a different cart. Please retry.");
        }
        return {
          ...(existingIdem.responseJson as Record<string, unknown>),
          idempotentReplay: true,
        };
      }

      // 2. Lock tenant row to read policy & allocate strictly sequential invoice/order number
      const tenantRows = await tx.$queryRaw<LockedTenantPolicyRow[]>`
        SELECT id, currency, tax_rate, max_cashier_discount_pct, min_margin_pct, invoice_prefix, next_invoice_seq
        FROM "tenants"
        WHERE "id" = ${auth.tenantId}::uuid
        FOR UPDATE
      `;
      const tenant = tenantRows[0];
      if (!tenant) throw new NotFoundException("Business account not found.");

      // 3. Validate location & optional shift
      const location = await tx.inventoryLocation.findFirst({
        where: { id: dto.locationId, tenantId: auth.tenantId, isActive: true },
      });
      if (!location) throw new NotFoundException("Active store location not found.");

      let activeShift: { id: string; registerId: string; expectedCash: Prisma.Decimal } | null = null;
      if (dto.shiftId) {
        activeShift = await tx.cashierShift.findFirst({
          where: { id: dto.shiftId, tenantId: auth.tenantId, status: "OPEN" },
          select: { id: true, registerId: true, expectedCash: true },
        });
        if (!activeShift) throw new BadRequestException("Selected cashier shift is not open.");
      } else {
        activeShift = await tx.cashierShift.findFirst({
          where: { tenantId: auth.tenantId, locationId: location.id, status: "OPEN" },
          select: { id: true, registerId: true, expectedCash: true },
          orderBy: { openedAt: "desc" },
        });
      }

      // 4. Aggregate duplicate variant lines & load authoritative DB variants + products
      const mergedMap = new Map<string, { quantity: number; lineDiscountCents: number; overridePriceCents: number | null }>();
      for (const l of dto.lines) {
        const prev = mergedMap.get(l.variantId);
        const discCents = toCents(l.lineDiscount ?? 0);
        const overrideCents = l.overrideUnitPrice !== undefined ? toCents(l.overrideUnitPrice) : null;
        if (prev) {
          prev.quantity += l.quantity;
          prev.lineDiscountCents += discCents;
          if (overrideCents !== null) prev.overridePriceCents = overrideCents;
        } else {
          mergedMap.set(l.variantId, {
            quantity: l.quantity,
            lineDiscountCents: discCents,
            overridePriceCents: overrideCents,
          });
        }
      }

      const sortedVariantIds = Array.from(mergedMap.keys()).sort();
      const dbVariants = await tx.productVariant.findMany({
        where: { tenantId: auth.tenantId, id: { in: sortedVariantIds }, isActive: true },
        include: {
          product: {
            select: { id: true, name: true, status: true, trackInventory: true, taxRateOverride: true },
          },
        },
      });
      const vMap = new Map(dbVariants.map((v) => [v.id, v]));
      if (dbVariants.length !== sortedVariantIds.length) {
        throw new BadRequestException("One or more selected products are no longer available.");
      }

      const canOverridePrice = auth.permissions.includes("pricing.override");
      const tenantTaxRate = Number(tenant.tax_rate);
      const maxCashierDiscountPct = Number(tenant.max_cashier_discount_pct);
      const minMarginPct = Number(tenant.min_margin_pct);

      // 5. Compute authoritative line totals in integer cents
      let subtotalCents = 0;
      let lineDiscountTotalCents = 0;
      let costTotalCents = 0;

      const computedLines: Array<{
        variant: (typeof dbVariants)[number];
        quantity: number;
        unitPriceCents: number;
        unitCostCents: number;
        lineDiscountCents: number;
        taxRate: number;
        netBeforeOrderDiscountCents: number;
      }> = [];

      for (const variantId of sortedVariantIds) {
        const v = vMap.get(variantId)!;
        if (v.product.status !== "ACTIVE") {
          throw new BadRequestException(`${v.product.name} is not active for sale.`);
        }
        const reqLine = mergedMap.get(variantId)!;
        const catalogPriceCents = toCents(v.promotionalPrice ?? v.sellingPrice);
        let unitPriceCents = catalogPriceCents;
        if (reqLine.overridePriceCents !== null && reqLine.overridePriceCents !== catalogPriceCents) {
          if (!canOverridePrice) {
            throw new ForbiddenException("Price override requires manager approval.");
          }
          unitPriceCents = reqLine.overridePriceCents;
        }
        const unitCostCents = toCents(v.costPrice);
        const grossLineCents = unitPriceCents * reqLine.quantity;
        if (reqLine.lineDiscountCents > grossLineCents) {
          throw new BadRequestException(`Discount on ${v.product.name} cannot exceed the item price.`);
        }
        subtotalCents += grossLineCents;
        lineDiscountTotalCents += reqLine.lineDiscountCents;
        costTotalCents += unitCostCents * reqLine.quantity;

        computedLines.push({
          variant: v,
          quantity: reqLine.quantity,
          unitPriceCents,
          unitCostCents,
          lineDiscountCents: reqLine.lineDiscountCents,
          taxRate: v.product.taxRateOverride !== null ? Number(v.product.taxRateOverride) : tenantTaxRate,
          netBeforeOrderDiscountCents: grossLineCents - reqLine.lineDiscountCents,
        });
      }

      const orderDiscountCents = toCents(dto.orderDiscount ?? 0);
      const totalDiscountCents = lineDiscountTotalCents + orderDiscountCents;
      if (totalDiscountCents > subtotalCents) {
        throw new BadRequestException("Total discount cannot exceed the order subtotal.");
      }

      // 6. Smart Discount Guard (protects discounts & margin without disclosing costs to unauthorized cashiers)
      const effectiveDiscountPct = subtotalCents > 0 ? (totalDiscountCents / subtotalCents) * 100 : 0;
      const netBeforeTaxCents = subtotalCents - totalDiscountCents;
      if (totalDiscountCents > 0 && !canOverridePrice) {
        if (effectiveDiscountPct > maxCashierDiscountPct) {
          throw new ForbiddenException("This discount requires manager approval.");
        }
        if (costTotalCents > 0 && netBeforeTaxCents > 0) {
          const marginPct = ((netBeforeTaxCents - costTotalCents) / netBeforeTaxCents) * 100;
          if (marginPct < minMarginPct) {
            throw new ForbiddenException("This discount requires manager approval.");
          }
        }
      }

      // Allocate order-level discount proportionally across lines to compute exact per-line tax & snapshot totals
      const baseNetSum = computedLines.reduce((s, l) => s + l.netBeforeOrderDiscountCents, 0);
      let remainingOrderDisc = orderDiscountCents;
      let taxTotalCents = 0;

      const finalLines = computedLines.map((line, idx) => {
        const share =
          idx === computedLines.length - 1
            ? remainingOrderDisc
            : baseNetSum > 0
              ? Math.round((orderDiscountCents * line.netBeforeOrderDiscountCents) / baseNetSum)
              : 0;
        remainingOrderDisc -= share;
        const totalLineDiscount = line.lineDiscountCents + share;
        const taxableCents = Math.max(line.unitPriceCents * line.quantity - totalLineDiscount, 0);
        const taxCents = Math.round((taxableCents * line.taxRate) / 100);
        taxTotalCents += taxCents;
        return {
          ...line,
          totalLineDiscountCents: totalLineDiscount,
          taxCents,
          lineTotalCents: taxableCents + taxCents,
        };
      });

      const grandTotalCents = netBeforeTaxCents + taxTotalCents;

      // 7. Validate payment allocations (split & mixed payments; exact cash change)
      let nonCashCents = 0;
      let cashTenderedCents = 0;
      for (const p of dto.payments) {
        const c = toCents(p.amount);
        if (p.method === PaymentMethod.CASH) cashTenderedCents += c;
        else nonCashCents += c;
      }
      if (nonCashCents > grandTotalCents) {
        throw new BadRequestException("Card or bank transfer amount cannot exceed the total due.");
      }
      const totalTenderedCents = nonCashCents + cashTenderedCents;
      if (totalTenderedCents < grandTotalCents) {
        throw new BadRequestException("Payment received is less than the total payable amount.");
      }
      const changeGivenCents = totalTenderedCents - grandTotalCents;

      // 8. Lock inventory balances in deterministic sorted variantId order and validate stock!
      const lockedBalances = new Map<string, LockedBalanceRow>();
      for (const line of finalLines) {
        if (!line.variant.product.trackInventory) continue;

        await tx.$executeRaw`
          INSERT INTO "inventory_balances" ("id", "tenant_id", "variant_id", "location_id", "on_hand", "reserved", "updated_at")
          VALUES (${randomUUID()}::uuid, ${auth.tenantId}::uuid, ${line.variant.id}::uuid, ${location.id}::uuid, 0, 0, NOW())
          ON CONFLICT ("tenant_id", "variant_id", "location_id") DO NOTHING
        `;
        const balRows = await tx.$queryRaw<LockedBalanceRow[]>`
          SELECT "id", "on_hand", "reserved"
          FROM "inventory_balances"
          WHERE "tenant_id" = ${auth.tenantId}::uuid
            AND "variant_id" = ${line.variant.id}::uuid
            AND "location_id" = ${location.id}::uuid
          FOR UPDATE
        `;
        const bal = balRows[0];
        const available = bal ? bal.on_hand - bal.reserved : 0;
        if (!bal || available < line.quantity) {
          throw new ConflictException(
            `The available stock has changed for ${line.variant.product.name} (${line.variant.name}). Only ${Math.max(available, 0)} available.`,
          );
        }
        lockedBalances.set(line.variant.id, bal);
      }

      // 9. Allocate sequential invoice & order numbers
      const seq = tenant.next_invoice_seq;
      const invoiceNumber = `${tenant.invoice_prefix}-${seq}`;
      const orderNumber = `ORD-${seq}`;
      await tx.tenant.update({
        where: { id: auth.tenantId },
        data: { nextInvoiceSeq: seq + 1 },
      });

      let customerRecord: { id: string; fullName: string; phone: string | null } | null = null;
      if (dto.customerId) {
        customerRecord = await tx.customer.findFirst({
          where: { id: dto.customerId, tenantId: auth.tenantId, isActive: true },
          select: { id: true, fullName: true, phone: true },
        });
        if (!customerRecord) throw new NotFoundException("Selected customer not found.");
      }

      // 10. Create SalesOrder + immutable SalesOrderItems
      const orderId = randomUUID();
      const order = await tx.salesOrder.create({
        data: {
          id: orderId,
          tenantId: auth.tenantId,
          orderNumber,
          invoiceNumber,
          locationId: location.id,
          registerId: activeShift?.registerId ?? dto.registerId ?? null,
          shiftId: activeShift?.id ?? null,
          cashierUserId: auth.userId,
          customerId: customerRecord?.id ?? null,
          customerName: dto.customerName?.trim() || customerRecord?.fullName || null,
          customerPhone: dto.customerPhone?.trim() || customerRecord?.phone || null,
          channel: dto.channel ?? "POS",
          status: "COMPLETED",
          paymentStatus: "PAID",
          fulfillmentStatus: "DELIVERED",
          currency: tenant.currency,
          subtotal: fromCents(subtotalCents),
          discountTotal: fromCents(totalDiscountCents),
          taxRate: tenantTaxRate,
          taxTotal: fromCents(taxTotalCents),
          grandTotal: fromCents(grandTotalCents),
          amountPaid: fromCents(grandTotalCents),
          changeGiven: fromCents(changeGivenCents),
          costTotal: fromCents(costTotalCents),
          discountReason: dto.discountReason?.trim() || null,
          approvedByUserId: totalDiscountCents > 0 && canOverridePrice ? auth.userId : null,
          notes: dto.notes?.trim() || null,
        },
      });

      const createdItems = [];
      for (const line of finalLines) {
        const item = await tx.salesOrderItem.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            orderId: order.id,
            productId: line.variant.product.id,
            variantId: line.variant.id,
            productName: line.variant.product.name,
            variantName: line.variant.name,
            sku: line.variant.sku,
            quantity: line.quantity,
            shippedQuantity: line.quantity,
            unitPrice: fromCents(line.unitPriceCents),
            unitCost: fromCents(line.unitCostCents),
            lineDiscount: fromCents(line.totalLineDiscountCents),
            taxRate: line.taxRate,
            taxAmount: fromCents(line.taxCents),
            lineTotal: fromCents(line.lineTotalCents),
          },
        });
        createdItems.push(item);

        // 11. Deduct stock & append immutable SALE_DEDUCTION movement
        if (line.variant.product.trackInventory) {
          const bal = lockedBalances.get(line.variant.id)!;
          const nextOnHand = bal.on_hand - line.quantity;
          await tx.inventoryBalance.update({
            where: { id: bal.id },
            data: { onHand: nextOnHand },
          });
          await tx.stockMovement.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              variantId: line.variant.id,
              locationId: location.id,
              movementType: StockMovementType.SALE_DEDUCTION,
              quantityDelta: -line.quantity,
              balanceAfter: nextOnHand,
              unitCost: fromCents(line.unitCostCents),
              referenceType: "sales_order",
              referenceId: order.invoiceNumber,
              reason: `Sale ${order.invoiceNumber}`,
              actorUserId: auth.userId,
            },
          });
        }
      }

      // 12. Record Payment rows (net applied + tendered + change)
      let remainingDueCents = grandTotalCents;
      let netCashAppliedCents = 0;
      const recordedPayments = [];

      // Apply non-cash payments first, then cash (so cash carries change)
      const orderedPayments = [...dto.payments].sort((a, b) =>
        a.method === PaymentMethod.CASH ? 1 : b.method === PaymentMethod.CASH ? -1 : 0,
      );
      for (const p of orderedPayments) {
        const tenderedCents = toCents(p.amount);
        const appliedCents = Math.min(tenderedCents, remainingDueCents);
        if (appliedCents <= 0) continue;
        const changeCents = tenderedCents - appliedCents;
        remainingDueCents -= appliedCents;
        if (p.method === PaymentMethod.CASH) {
          netCashAppliedCents += appliedCents;
        }
        const payRow = await tx.payment.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            orderId: order.id,
            shiftId: activeShift?.id ?? null,
            method: p.method,
            amount: fromCents(appliedCents),
            tenderedAmount: fromCents(tenderedCents),
            changeAmount: fromCents(changeCents),
            externalReference: p.externalReference?.trim() || null,
            recordedByUserId: auth.userId,
          },
        });
        recordedPayments.push({
          id: payRow.id,
          method: payRow.method,
          amount: Number(payRow.amount),
          tenderedAmount: Number(payRow.tenderedAmount),
          changeAmount: Number(payRow.changeAmount),
          externalReference: payRow.externalReference,
        });
      }

      // Update active shift drawer cash if cash was received
      if (activeShift && netCashAppliedCents > 0) {
        await tx.cashMovement.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            shiftId: activeShift.id,
            movementType: "CASH_SALE",
            amount: fromCents(netCashAppliedCents),
            reason: `Sale ${order.invoiceNumber}`,
            actorUserId: auth.userId,
          },
        });
        const nextExpected = toCents(activeShift.expectedCash) + netCashAppliedCents;
        await tx.cashierShift.update({
          where: { id: activeShift.id },
          data: { expectedCash: fromCents(nextExpected) },
        });
      }

      // 13. Issue high-entropy opaque public QR receipt token (SHA-256 hashed in DB)
      const rawReceiptToken = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(rawReceiptToken).digest("hex");
      await tx.receiptToken.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          orderId: order.id,
          tokenHash,
        },
      });

      const responsePayload = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        invoiceNumber: order.invoiceNumber,
        currency: order.currency,
        status: order.status,
        paymentStatus: order.paymentStatus,
        subtotal: Number(order.subtotal),
        discountTotal: Number(order.discountTotal),
        taxRate: Number(order.taxRate),
        taxTotal: Number(order.taxTotal),
        grandTotal: Number(order.grandTotal),
        amountPaid: Number(order.amountPaid),
        changeGiven: Number(order.changeGiven),
        createdAt: order.createdAt.toISOString(),
        receiptToken: rawReceiptToken,
        items: createdItems.map((i) => ({
          id: i.id,
          variantId: i.variantId,
          sku: i.sku,
          productName: i.productName,
          variantName: i.variantName,
          quantity: i.quantity,
          unitPrice: Number(i.unitPrice),
          lineDiscount: Number(i.lineDiscount),
          taxAmount: Number(i.taxAmount),
          lineTotal: Number(i.lineTotal),
        })),
        payments: recordedPayments,
      };

      // 14. Save idempotency record & security audit event
      await tx.checkoutIdempotencyRecord.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          idempotencyKey: dto.idempotencyKey,
          requestHash: canonicalHash,
          orderId: order.id,
          responseJson: responsePayload as unknown as Prisma.InputJsonValue,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "pos.sale_completed",
        resourceType: "sales_order",
        resourceId: order.id,
        requestId,
        metadata: {
          invoiceNumber: order.invoiceNumber,
          itemCount: createdItems.length,
          grandTotal: Number(order.grandTotal),
          discountTotal: Number(order.discountTotal),
        },
      });

      return { ...responsePayload, idempotentReplay: false };
    });
  }
}
