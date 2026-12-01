import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PaymentMethod, Prisma, ReturnItemCondition, StockMovementType } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import {
  CancelOrderDto,
  CreateOnlineOrderDto,
  CreateReturnDto,
  ListOrdersQueryDto,
  RecordOrderPaymentDto,
} from "./dto/orders.dto";

function toCents(val: number | Prisma.Decimal): number {
  return Math.round(Number(val) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function hashPayload(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function dateKeyInTimezone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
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
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async listOrders(auth: AuthContext, query: ListOrdersQueryDto) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const search = query.search?.trim();
      const createdAtFilter: Prisma.DateTimeFilter = {};
      if (query.dateFrom) createdAtFilter.gte = new Date(query.dateFrom);
      if (query.dateTo) {
        const end = new Date(query.dateTo);
        end.setHours(23, 59, 59, 999);
        createdAtFilter.lte = end;
      }

      const where: Prisma.SalesOrderWhereInput = {
        tenantId: auth.tenantId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.fulfillmentStatus ? { fulfillmentStatus: query.fulfillmentStatus } : {}),
        ...(query.channel ? { channel: query.channel } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.paymentMethod ? { payments: { some: { method: query.paymentMethod } } } : {}),
        ...(query.dateFrom || query.dateTo ? { createdAt: createdAtFilter } : {}),
        ...(search
          ? {
              OR: [
                { orderNumber: { contains: search, mode: "insensitive" } },
                { invoiceNumber: { contains: search, mode: "insensitive" } },
                { customerName: { contains: search, mode: "insensitive" } },
                { customerPhone: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      const [total, orders] = await Promise.all([
        tx.salesOrder.count({ where }),
        tx.salesOrder.findMany({
          where,
          include: {
            cashier: { select: { id: true, fullName: true } },
            location: { select: { id: true, code: true, name: true } },
            payments: { select: { id: true, method: true, amount: true } },
            _count: { select: { items: true, returns: true } },
          },
          orderBy: { createdAt: "desc" },
          skip,
          take: pageSize,
        }),
      ]);

      return {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        items: orders.map((o) => {
          const grand = Number(o.grandTotal);
          const refunded = Number(o.refundedTotal);
          const cost = Number(o.costTotal);
          const methods = Array.from(new Set(o.payments.map((p) => p.method)));
          const fallbackMethod = Number(o.codAmount) > 0 ? "CASH_ON_DELIVERY" : "BANK_TRANSFER";
          return {
            id: o.id,
            orderNumber: o.orderNumber,
            invoiceNumber: o.invoiceNumber,
            channel: o.channel,
            status: o.status,
            paymentStatus: o.paymentStatus,
            fulfillmentStatus: o.fulfillmentStatus,
            paymentMethod: methods.length > 1 ? "MIXED" : methods[0] ?? fallbackMethod,
            currency: o.currency,
            customerId: o.customerId,
            customerName: o.customerName,
            customerPhone: o.customerPhone,
            cashierName: o.cashier?.fullName ?? null,
            locationName: o.location.name,
            itemCount: o._count.items,
            returnCount: o._count.returns,
            subtotal: Number(o.subtotal),
            discountTotal: Number(o.discountTotal),
            deliveryCharge: Number(o.deliveryCharge),
            taxTotal: Number(o.taxTotal),
            grandTotal: grand,
            amountPaid: Number(o.amountPaid),
            codAmount: Number(o.codAmount),
            codCollected: o.codCollected,
            refundedTotal: refunded,
            expectedDeliveryDate: o.expectedDeliveryDate,
            ...(canSeeProfit ? { costTotal: cost, estimatedProfit: Number((grand - refunded - cost).toFixed(2)) } : {}),
            createdAt: o.createdAt,
          };
        }),
      };
    });
  }

  async getOrderDetail(auth: AuthContext, id: string) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id, tenantId: auth.tenantId },
        include: {
          tenant: { select: { name: true, businessPhone: true, businessAddress: true, receiptFooter: true } },
          location: { select: { id: true, code: true, name: true } },
          cashier: { select: { id: true, fullName: true } },
          customer: { select: { id: true, fullName: true, phone: true, email: true } },
          items: { orderBy: { createdAt: "asc" } },
          payments: { orderBy: { createdAt: "asc" } },
          returns: {
            include: {
              items: true,
              refunds: true,
              processedBy: { select: { fullName: true } },
            },
            orderBy: { createdAt: "desc" },
          },
        },
      });
      if (!order) throw new NotFoundException("Order not found.");

      return {
        id: order.id,
        orderNumber: order.orderNumber,
        invoiceNumber: order.invoiceNumber,
        channel: order.channel,
        status: order.status,
        paymentStatus: order.paymentStatus,
        fulfillmentStatus: order.fulfillmentStatus,
        currency: order.currency,
        business: order.tenant,
        location: order.location,
        cashierName: order.cashier?.fullName ?? null,
        customerId: order.customerId,
        customer: order.customer,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        shippingAddressSnapshot: order.shippingAddressSnapshot,
        subtotal: Number(order.subtotal),
        discountTotal: Number(order.discountTotal),
        deliveryCharge: Number(order.deliveryCharge),
        taxRate: Number(order.taxRate),
        taxTotal: Number(order.taxTotal),
        grandTotal: Number(order.grandTotal),
        amountPaid: Number(order.amountPaid),
        balanceDue: Number(Math.max(0, Number(order.grandTotal) - Number(order.amountPaid)).toFixed(2)),
        codAmount: Number(order.codAmount),
        codCollected: order.codCollected,
        changeGiven: Number(order.changeGiven),
        refundedTotal: Number(order.refundedTotal),
        ...(canSeeProfit ? { costTotal: Number(order.costTotal) } : {}),
        expectedDeliveryDate: order.expectedDeliveryDate,
        confirmedAt: order.confirmedAt,
        cancelledAt: order.cancelledAt,
        cancelReason: order.cancelReason,
        notes: order.notes,
        createdAt: order.createdAt,
        items: order.items.map((i) => ({
          id: i.id,
          productId: i.productId,
          variantId: i.variantId,
          sku: i.sku,
          productName: i.productName,
          variantName: i.variantName,
          quantity: i.quantity,
          reservedQuantity: i.reservedQuantity,
          shippedQuantity: i.shippedQuantity,
          returnedQuantity: i.returnedQuantity,
          returnableQuantity: Math.max(
            0,
            (order.channel === "POS" ? i.quantity : i.shippedQuantity) - i.returnedQuantity,
          ),
          unitPrice: Number(i.unitPrice),
          ...(canSeeProfit ? { unitCost: Number(i.unitCost) } : {}),
          lineDiscount: Number(i.lineDiscount),
          taxRate: Number(i.taxRate),
          taxAmount: Number(i.taxAmount),
          lineTotal: Number(i.lineTotal),
        })),
        payments: order.payments.map((p) => ({
          id: p.id,
          method: p.method,
          amount: Number(p.amount),
          tenderedAmount: Number(p.tenderedAmount),
          changeAmount: Number(p.changeAmount),
          externalReference: p.externalReference,
          createdAt: p.createdAt,
        })),
        returns: order.returns.map((r) => ({
          id: r.id,
          returnNumber: r.returnNumber,
          reason: r.reason,
          refundTotal: Number(r.refundTotal),
          processedBy: r.processedBy?.fullName ?? null,
          createdAt: r.createdAt,
          items: r.items.map((ri) => ({
            id: ri.id,
            orderItemId: ri.orderItemId,
            quantity: ri.quantity,
            condition: ri.condition,
            restocked: ri.restocked,
            refundAmount: Number(ri.refundAmount),
          })),
          refunds: r.refunds.map((rf) => ({
            id: rf.id,
            method: rf.method,
            amount: Number(rf.amount),
            externalReference: rf.externalReference,
          })),
        })),
      };
    });
  }

  /* ------------------------------------ Multi-Channel Online Orders & Stock Reservation */
  async createOnlineOrder(auth: AuthContext, dto: CreateOnlineOrderDto, requestId?: string) {
    const canonicalHash = hashPayload({
      channel: dto.channel,
      locationId: dto.locationId ?? null,
      customerId: dto.customerId ?? null,
      orderDiscount: dto.orderDiscount ?? 0,
      deliveryCharge: dto.deliveryCharge ?? 0,
      paymentMethod: dto.paymentMethod,
      initialPaymentAmount: dto.initialPaymentAmount ?? 0,
      confirmImmediately: Boolean(dto.confirmImmediately),
      lines: dto.lines.map((l) => ({
        variantId: l.variantId,
        quantity: l.quantity,
        lineDiscount: l.lineDiscount ?? 0,
      })),
    });

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existingIdem = await tx.checkoutIdempotencyRecord.findUnique({
        where: {
          tenantId_idempotencyKey: { tenantId: auth.tenantId, idempotencyKey: dto.idempotencyKey },
        },
      });
      if (existingIdem) {
        if (existingIdem.requestHash !== canonicalHash) {
          throw new ConflictException("This order reference key was already used with different items.");
        }
        return {
          ...(existingIdem.responseJson as Record<string, unknown>),
          idempotentReplay: true,
        };
      }

      const tenantRows = await tx.$queryRaw<LockedTenantPolicyRow[]>`
        SELECT id, currency, tax_rate, max_cashier_discount_pct, min_margin_pct, invoice_prefix, next_invoice_seq
        FROM "tenants"
        WHERE "id" = ${auth.tenantId}::uuid
        FOR UPDATE
      `;
      const tenant = tenantRows[0];
      if (!tenant) throw new NotFoundException("Business account not found.");

      const location = dto.locationId
        ? await tx.inventoryLocation.findFirst({
            where: { id: dto.locationId, tenantId: auth.tenantId, isActive: true },
          })
        : await tx.inventoryLocation.findFirst({
            where: { tenantId: auth.tenantId, isActive: true },
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          });
      if (!location) throw new NotFoundException("Active store location not found.");

      let customerRecord: { id: string; fullName: string; phone: string | null } | null = null;
      if (dto.customerId) {
        customerRecord = await tx.customer.findFirst({
          where: { id: dto.customerId, tenantId: auth.tenantId, isActive: true },
          select: { id: true, fullName: true, phone: true },
        });
        if (!customerRecord) throw new NotFoundException("Selected customer was not found.");
      }

      let shippingAddressId: string | null = null;
      let shippingAddressSnapshot: Record<string, unknown> | null = null;
      if (dto.shippingAddressId) {
        const addr = await tx.customerAddress.findFirst({
          where: {
            id: dto.shippingAddressId,
            tenantId: auth.tenantId,
            ...(customerRecord ? { customerId: customerRecord.id } : {}),
          },
        });
        if (!addr) throw new NotFoundException("Selected delivery address was not found.");
        shippingAddressId = addr.id;
        shippingAddressSnapshot = {
          label: addr.label,
          recipientName: addr.recipientName ?? customerRecord?.fullName ?? dto.customerName ?? null,
          phone: addr.phone ?? customerRecord?.phone ?? dto.customerPhone ?? null,
          line1: addr.line1,
          line2: addr.line2,
          city: addr.city,
          district: addr.district,
          postalCode: addr.postalCode,
          country: addr.country,
        };
      } else if (dto.shippingAddress) {
        shippingAddressSnapshot = {
          label: dto.shippingAddress.label ?? "Delivery",
          recipientName: dto.shippingAddress.recipientName ?? customerRecord?.fullName ?? dto.customerName ?? null,
          phone: dto.shippingAddress.phone ?? customerRecord?.phone ?? dto.customerPhone ?? null,
          line1: dto.shippingAddress.line1,
          line2: dto.shippingAddress.line2 ?? null,
          city: dto.shippingAddress.city,
          district: dto.shippingAddress.district ?? null,
          postalCode: dto.shippingAddress.postalCode ?? null,
          country: dto.shippingAddress.country ?? "Sri Lanka",
        };
      }

      const mergedMap = new Map<string, { quantity: number; lineDiscountCents: number }>();
      for (const l of dto.lines) {
        const prev = mergedMap.get(l.variantId);
        const discCents = toCents(l.lineDiscount ?? 0);
        if (prev) {
          prev.quantity += l.quantity;
          prev.lineDiscountCents += discCents;
        } else {
          mergedMap.set(l.variantId, { quantity: l.quantity, lineDiscountCents: discCents });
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

      let subtotalCents = 0;
      let lineDiscountTotalCents = 0;
      let costTotalCents = 0;

      const computedLines = sortedVariantIds.map((variantId) => {
        const v = vMap.get(variantId)!;
        if (v.product.status !== "ACTIVE") {
          throw new BadRequestException(`${v.product.name} is not active for sale.`);
        }
        const reqLine = mergedMap.get(variantId)!;
        const unitPriceCents = toCents(v.promotionalPrice ?? v.sellingPrice);
        const unitCostCents = toCents(v.costPrice);
        const grossLineCents = unitPriceCents * reqLine.quantity;
        if (reqLine.lineDiscountCents > grossLineCents) {
          throw new BadRequestException(`Discount on ${v.product.name} cannot exceed the item price.`);
        }
        subtotalCents += grossLineCents;
        lineDiscountTotalCents += reqLine.lineDiscountCents;
        costTotalCents += unitCostCents * reqLine.quantity;
        return {
          variant: v,
          quantity: reqLine.quantity,
          unitPriceCents,
          unitCostCents,
          lineDiscountCents: reqLine.lineDiscountCents,
          taxRate: v.product.taxRateOverride !== null ? Number(v.product.taxRateOverride) : tenantTaxRate,
          netBeforeOrderDiscountCents: grossLineCents - reqLine.lineDiscountCents,
        };
      });

      const orderDiscountCents = toCents(dto.orderDiscount ?? 0);
      const totalDiscountCents = lineDiscountTotalCents + orderDiscountCents;
      if (totalDiscountCents > subtotalCents) {
        throw new BadRequestException("Total discount cannot exceed the order subtotal.");
      }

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

      const deliveryChargeCents = toCents(dto.deliveryCharge ?? 0);
      const grandTotalCents = netBeforeTaxCents + taxTotalCents + deliveryChargeCents;

      const initialPaymentCents = toCents(dto.initialPaymentAmount ?? 0);
      if (initialPaymentCents > grandTotalCents) {
        throw new BadRequestException("Initial payment cannot exceed the order total.");
      }

      const remainingDueCents = grandTotalCents - initialPaymentCents;
      const codAmountCents = dto.paymentMethod === PaymentMethod.CASH_ON_DELIVERY ? remainingDueCents : 0;
      const paymentStatus =
        initialPaymentCents >= grandTotalCents && grandTotalCents > 0
          ? "PAID"
          : initialPaymentCents > 0
            ? "PARTIALLY_PAID"
            : "UNPAID";

      const confirmNow = Boolean(dto.confirmImmediately);
      const lockedBalances = new Map<string, LockedBalanceRow>();
      if (confirmNow) {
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
              `Insufficient available stock for ${line.variant.product.name} (${line.variant.name}). Only ${Math.max(available, 0)} available to reserve.`,
            );
          }
          lockedBalances.set(line.variant.id, bal);
        }
      }

      const seq = tenant.next_invoice_seq;
      const invoiceNumber = `${tenant.invoice_prefix}-${seq}`;
      const orderNumber = `ORD-${seq}`;
      await tx.tenant.update({
        where: { id: auth.tenantId },
        data: { nextInvoiceSeq: seq + 1 },
      });

      const orderId = randomUUID();
      const now = new Date();
      const order = await tx.salesOrder.create({
        data: {
          id: orderId,
          tenantId: auth.tenantId,
          orderNumber,
          invoiceNumber,
          locationId: location.id,
          cashierUserId: auth.userId,
          customerId: customerRecord?.id ?? null,
          shippingAddressId,
          shippingAddressSnapshot: shippingAddressSnapshot
            ? (shippingAddressSnapshot as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          customerName: dto.customerName?.trim() || customerRecord?.fullName || null,
          customerPhone: dto.customerPhone?.trim() || customerRecord?.phone || null,
          channel: dto.channel,
          status: confirmNow ? "CONFIRMED" : "PENDING",
          paymentStatus,
          fulfillmentStatus: confirmNow ? "CONFIRMED" : "UNFULFILLED",
          currency: tenant.currency,
          subtotal: fromCents(subtotalCents),
          discountTotal: fromCents(totalDiscountCents),
          deliveryCharge: fromCents(deliveryChargeCents),
          taxRate: tenantTaxRate,
          taxTotal: fromCents(taxTotalCents),
          grandTotal: fromCents(grandTotalCents),
          amountPaid: fromCents(initialPaymentCents),
          codAmount: fromCents(codAmountCents),
          codCollected: false,
          costTotal: fromCents(costTotalCents),
          expectedDeliveryDate: dto.expectedDeliveryDate ? new Date(dto.expectedDeliveryDate) : null,
          confirmedAt: confirmNow ? now : null,
          notes: dto.notes?.trim() || null,
        },
      });

      for (const line of finalLines) {
        const shouldReserve = confirmNow && line.variant.product.trackInventory;
        await tx.salesOrderItem.create({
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
            reservedQuantity: shouldReserve ? line.quantity : 0,
            shippedQuantity: 0,
            unitPrice: fromCents(line.unitPriceCents),
            unitCost: fromCents(line.unitCostCents),
            lineDiscount: fromCents(line.totalLineDiscountCents),
            taxRate: line.taxRate,
            taxAmount: fromCents(line.taxCents),
            lineTotal: fromCents(line.lineTotalCents),
          },
        });

        if (shouldReserve) {
          const bal = lockedBalances.get(line.variant.id)!;
          await tx.inventoryBalance.update({
            where: { id: bal.id },
            data: { reserved: bal.reserved + line.quantity },
          });
        }
      }

      if (initialPaymentCents > 0) {
        await tx.payment.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            orderId: order.id,
            method:
              dto.paymentMethod === PaymentMethod.CASH_ON_DELIVERY
                ? PaymentMethod.BANK_TRANSFER
                : dto.paymentMethod,
            amount: fromCents(initialPaymentCents),
            tenderedAmount: fromCents(initialPaymentCents),
            changeAmount: 0,
            externalReference: dto.paymentReference?.trim() || null,
            recordedByUserId: auth.userId,
          },
        });
      }

      const response = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        invoiceNumber: order.invoiceNumber,
        channel: order.channel,
        status: order.status,
        paymentStatus: order.paymentStatus,
        fulfillmentStatus: order.fulfillmentStatus,
        currency: order.currency,
        subtotal: fromCents(subtotalCents),
        discountTotal: fromCents(totalDiscountCents),
        deliveryCharge: fromCents(deliveryChargeCents),
        taxTotal: fromCents(taxTotalCents),
        grandTotal: fromCents(grandTotalCents),
        amountPaid: fromCents(initialPaymentCents),
        codAmount: fromCents(codAmountCents),
        stockReserved: confirmNow,
        createdAt: order.createdAt,
      };

      await tx.checkoutIdempotencyRecord.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          idempotencyKey: dto.idempotencyKey,
          requestHash: canonicalHash,
          orderId: order.id,
          responseJson: response as unknown as Prisma.InputJsonValue,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: confirmNow ? "orders.online_created_and_confirmed" : "orders.online_created",
        resourceType: "sales_order",
        resourceId: order.id,
        requestId,
        metadata: {
          orderNumber,
          channel: dto.channel,
          grandTotal: fromCents(grandTotalCents),
          confirmNow,
        },
      });

      return response;
    });
  }

  async confirmOrder(auth: AuthContext, orderId: string, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
        include: {
          items: {
            include: {
              variant: { include: { product: { select: { trackInventory: true } } } },
            },
          },
        },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status === "CONFIRMED") {
        return {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          fulfillmentStatus: order.fulfillmentStatus,
          alreadyConfirmed: true,
        };
      }
      if (order.status !== "PENDING") {
        throw new BadRequestException("Only pending orders can be confirmed.");
      }

      const sortedItems = [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
      const lockedBalances = new Map<string, LockedBalanceRow>();

      for (const item of sortedItems) {
        if (!item.variant.product.trackInventory) continue;
        await tx.$executeRaw`
          INSERT INTO "inventory_balances" ("id", "tenant_id", "variant_id", "location_id", "on_hand", "reserved", "updated_at")
          VALUES (${randomUUID()}::uuid, ${auth.tenantId}::uuid, ${item.variantId}::uuid, ${order.locationId}::uuid, 0, 0, NOW())
          ON CONFLICT ("tenant_id", "variant_id", "location_id") DO NOTHING
        `;
        const balRows = await tx.$queryRaw<LockedBalanceRow[]>`
          SELECT "id", "on_hand", "reserved"
          FROM "inventory_balances"
          WHERE "tenant_id" = ${auth.tenantId}::uuid
            AND "variant_id" = ${item.variantId}::uuid
            AND "location_id" = ${order.locationId}::uuid
          FOR UPDATE
        `;
        const bal = balRows[0];
        const available = bal ? bal.on_hand - bal.reserved : 0;
        if (!bal || available < item.quantity) {
          throw new ConflictException(
            `Insufficient available stock to confirm ${item.productName} (${item.variantName}). Only ${Math.max(available, 0)} available.`,
          );
        }
        lockedBalances.set(item.variantId, bal);
      }

      for (const item of sortedItems) {
        if (!item.variant.product.trackInventory) continue;
        const bal = lockedBalances.get(item.variantId)!;
        const nextReserved = bal.reserved + item.quantity;
        bal.reserved = nextReserved;
        await tx.inventoryBalance.update({
          where: { id: bal.id },
          data: { reserved: nextReserved },
        });
        await tx.salesOrderItem.update({
          where: { id: item.id },
          data: { reservedQuantity: item.quantity },
        });
      }

      const updated = await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: "CONFIRMED",
          fulfillmentStatus: "CONFIRMED",
          confirmedAt: new Date(),
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "orders.confirmed",
        resourceType: "sales_order",
        resourceId: order.id,
        requestId,
        metadata: { orderNumber: order.orderNumber },
      });

      return {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        status: updated.status,
        fulfillmentStatus: updated.fulfillmentStatus,
        confirmedAt: updated.confirmedAt,
        stockReserved: true,
      };
    });
  }

  async cancelOrder(auth: AuthContext, orderId: string, dto: CancelOrderDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status === "CANCELLED") {
        return {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          fulfillmentStatus: order.fulfillmentStatus,
          alreadyCancelled: true,
        };
      }
      const hasShipped = order.items.some((i) => i.shippedQuantity > 0);
      if (
        hasShipped ||
        order.status === "COMPLETED" ||
        order.status === "RETURNED" ||
        order.status === "PARTIALLY_RETURNED" ||
        ["SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED"].includes(order.fulfillmentStatus)
      ) {
        throw new BadRequestException(
          "Dispatched or completed orders cannot be cancelled. Process a customer return instead.",
        );
      }

      const itemsWithReserve = [...order.items]
        .filter((i) => i.reservedQuantity > 0)
        .sort((a, b) => a.variantId.localeCompare(b.variantId));

      for (const item of itemsWithReserve) {
        const balRows = await tx.$queryRaw<LockedBalanceRow[]>`
          SELECT "id", "on_hand", "reserved"
          FROM "inventory_balances"
          WHERE "tenant_id" = ${auth.tenantId}::uuid
            AND "variant_id" = ${item.variantId}::uuid
            AND "location_id" = ${order.locationId}::uuid
          FOR UPDATE
        `;
        if (balRows[0]) {
          const nextReserved = Math.max(0, balRows[0].reserved - item.reservedQuantity);
          await tx.inventoryBalance.update({
            where: { id: balRows[0].id },
            data: { reserved: nextReserved },
          });
        }
        await tx.salesOrderItem.update({
          where: { id: item.id },
          data: { reservedQuantity: 0 },
        });
      }

      const updated = await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: "CANCELLED",
          fulfillmentStatus: "CANCELLED",
          cancelledAt: new Date(),
          cancelReason: dto.reason,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "orders.cancelled",
        resourceType: "sales_order",
        resourceId: order.id,
        requestId,
        metadata: {
          orderNumber: order.orderNumber,
          reason: dto.reason,
          releasedUnits: itemsWithReserve.reduce((s, i) => s + i.reservedQuantity, 0),
        },
      });

      return {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        status: updated.status,
        fulfillmentStatus: updated.fulfillmentStatus,
        releasedReservedUnits: itemsWithReserve.reduce((s, i) => s + i.reservedQuantity, 0),
      };
    });
  }

  async recordOrderPayment(auth: AuthContext, orderId: string, dto: RecordOrderPaymentDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status === "CANCELLED" || order.status === "RETURNED") {
        throw new BadRequestException("Cannot record payment on a cancelled or fully returned order.");
      }

      const grandCents = toCents(order.grandTotal);
      const paidCents = toCents(order.amountPaid);
      const remainingCents = Math.max(0, grandCents - paidCents);
      const addCents = toCents(dto.amount);

      if (remainingCents === 0) {
        throw new BadRequestException("This order is already fully paid.");
      }
      if (addCents > remainingCents) {
        throw new BadRequestException(
          `Payment amount exceeds the remaining balance due (${fromCents(remainingCents)}).`,
        );
      }

      const payment = await tx.payment.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          orderId: order.id,
          method: dto.method,
          amount: fromCents(addCents),
          tenderedAmount: fromCents(addCents),
          changeAmount: 0,
          externalReference: dto.externalReference?.trim() || null,
          recordedByUserId: auth.userId,
        },
      });

      const nextPaidCents = paidCents + addCents;
      const nextPaymentStatus = nextPaidCents >= grandCents ? "PAID" : "PARTIALLY_PAID";
      const nextCodCollected =
        order.codCollected || (Number(order.codAmount) > 0 && nextPaidCents >= grandCents);

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          amountPaid: fromCents(nextPaidCents),
          paymentStatus: nextPaymentStatus,
          codCollected: nextCodCollected,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "orders.payment_recorded",
        resourceType: "payment",
        resourceId: payment.id,
        requestId,
        metadata: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          method: dto.method,
          amount: fromCents(addCents),
        },
      });

      return {
        paymentId: payment.id,
        orderId: order.id,
        amountPaid: fromCents(nextPaidCents),
        balanceDue: fromCents(Math.max(0, grandCents - nextPaidCents)),
        paymentStatus: nextPaymentStatus,
        codCollected: nextCodCollected,
      };
    });
  }

  async issueInvoiceReceiptLink(auth: AuthContext, orderId: string) {
    const detail = await this.getOrderDetail(auth, orderId);
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");

    await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      await tx.receiptToken.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          orderId,
          tokenHash,
        },
      });
    });

    return {
      ...detail,
      receiptToken: rawToken,
      publicReceiptPath: `/receipt/live/${rawToken}`,
    };
  }

  async listPayments(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const payments = await tx.payment.findMany({
        where: { tenantId: auth.tenantId },
        include: {
          order: { select: { id: true, orderNumber: true, invoiceNumber: true, status: true, currency: true } },
          recordedBy: { select: { fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      return payments.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        orderNumber: p.order.orderNumber,
        invoiceNumber: p.order.invoiceNumber,
        orderStatus: p.order.status,
        currency: p.order.currency,
        method: p.method,
        amount: Number(p.amount),
        tenderedAmount: Number(p.tenderedAmount),
        changeAmount: Number(p.changeAmount),
        externalReference: p.externalReference,
        recordedBy: p.recordedBy?.fullName ?? null,
        createdAt: p.createdAt,
      }));
    });
  }

  /* ---------------------------------------------- Partial & Full Returns */
  async createReturn(auth: AuthContext, orderId: string, dto: CreateReturnDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status === "RETURNED" || order.status === "CANCELLED") {
        throw new BadRequestException("This order has already been fully returned or cancelled.");
      }

      const itemById = new Map(order.items.map((i) => [i.id, i]));
      let totalRefundCents = 0;

      const returnPlan: Array<{
        orderItem: (typeof order.items)[number];
        quantity: number;
        condition: ReturnItemCondition;
        refundCents: number;
      }> = [];

      for (const reqItem of dto.items) {
        const orderItem = itemById.get(reqItem.orderItemId);
        if (!orderItem) {
          throw new NotFoundException("Order line item not found.");
        }
        const remaining = orderItem.quantity - orderItem.returnedQuantity;
        if (reqItem.quantity > remaining) {
          throw new BadRequestException(
            `Cannot return ${reqItem.quantity} units of ${orderItem.productName} (${orderItem.variantName}); only ${remaining} returnable.`,
          );
        }
        const originalLineTotalCents = toCents(orderItem.lineTotal);
        const refundCents = Math.round((originalLineTotalCents * reqItem.quantity) / orderItem.quantity);
        totalRefundCents += refundCents;
        returnPlan.push({
          orderItem,
          quantity: reqItem.quantity,
          condition: reqItem.condition,
          refundCents,
        });
      }

      const returnNumber = `RET-${Date.now().toString().slice(-6)}`;
      const salesReturn = await tx.salesReturn.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          orderId: order.id,
          returnNumber,
          reason: dto.reason,
          refundTotal: fromCents(totalRefundCents),
          processedByUserId: auth.userId,
        },
      });

      for (const plan of returnPlan) {
        const restocked = plan.condition === ReturnItemCondition.RESELLABLE;
        await tx.salesReturnItem.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            returnId: salesReturn.id,
            orderItemId: plan.orderItem.id,
            quantity: plan.quantity,
            condition: plan.condition,
            restocked,
            refundAmount: fromCents(plan.refundCents),
          },
        });

        await tx.salesOrderItem.update({
          where: { id: plan.orderItem.id },
          data: { returnedQuantity: plan.orderItem.returnedQuantity + plan.quantity },
        });

        if (restocked) {
          await tx.$executeRaw`
            INSERT INTO "inventory_balances" ("id", "tenant_id", "variant_id", "location_id", "on_hand", "reserved", "updated_at")
            VALUES (${randomUUID()}::uuid, ${auth.tenantId}::uuid, ${plan.orderItem.variantId}::uuid, ${order.locationId}::uuid, 0, 0, NOW())
            ON CONFLICT ("tenant_id", "variant_id", "location_id") DO NOTHING
          `;
          const locked = await tx.$queryRaw<Array<{ id: string; on_hand: number }>>`
            SELECT "id", "on_hand"
            FROM "inventory_balances"
            WHERE "tenant_id" = ${auth.tenantId}::uuid
              AND "variant_id" = ${plan.orderItem.variantId}::uuid
              AND "location_id" = ${order.locationId}::uuid
            FOR UPDATE
          `;
          if (locked[0]) {
            const nextOnHand = locked[0].on_hand + plan.quantity;
            await tx.inventoryBalance.update({
              where: { id: locked[0].id },
              data: { onHand: nextOnHand },
            });
            await tx.stockMovement.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                variantId: plan.orderItem.variantId,
                locationId: order.locationId,
                movementType: StockMovementType.RETURN_IN,
                quantityDelta: plan.quantity,
                balanceAfter: nextOnHand,
                unitCost: plan.orderItem.unitCost,
                referenceType: "sales_return",
                referenceId: returnNumber,
                reason: `Customer return (${order.invoiceNumber}): ${dto.reason}`,
                actorUserId: auth.userId,
              },
            });
          }
        }
      }

      if (totalRefundCents > 0) {
        await tx.refund.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            orderId: order.id,
            returnId: salesReturn.id,
            method: dto.refundMethod,
            amount: fromCents(totalRefundCents),
            externalReference: dto.externalReference?.trim() || null,
            processedByUserId: auth.userId,
          },
        });

        if (dto.refundMethod === PaymentMethod.CASH) {
          const openShift = await tx.cashierShift.findFirst({
            where: { tenantId: auth.tenantId, locationId: order.locationId, status: "OPEN" },
            orderBy: { openedAt: "desc" },
          });
          if (openShift) {
            await tx.cashMovement.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                shiftId: openShift.id,
                movementType: "CASH_REFUND",
                amount: fromCents(totalRefundCents),
                reason: `Refund ${returnNumber} (${order.invoiceNumber})`,
                actorUserId: auth.userId,
              },
            });
            const nextExpected = Math.max(0, toCents(openShift.expectedCash) - totalRefundCents);
            await tx.cashierShift.update({
              where: { id: openShift.id },
              data: { expectedCash: fromCents(nextExpected) },
            });
          }
        }
      }

      const updatedItems = await tx.salesOrderItem.findMany({ where: { tenantId: auth.tenantId, orderId: order.id } });
      const allReturned = updatedItems.every((i) => i.returnedQuantity >= i.quantity);
      const nextRefundedCents = toCents(order.refundedTotal) + totalRefundCents;

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          refundedTotal: fromCents(nextRefundedCents),
          status: allReturned ? "RETURNED" : "PARTIALLY_RETURNED",
          paymentStatus: allReturned ? "REFUNDED" : "PARTIALLY_REFUNDED",
          ...(allReturned ? { fulfillmentStatus: "RETURNED" } : {}),
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "orders.return_processed",
        resourceType: "sales_return",
        resourceId: salesReturn.id,
        requestId,
        metadata: {
          orderId: order.id,
          invoiceNumber: order.invoiceNumber,
          returnNumber,
          refundTotal: fromCents(totalRefundCents),
          refundMethod: dto.refundMethod,
        },
      });

      return {
        returnId: salesReturn.id,
        returnNumber,
        orderId: order.id,
        refundTotal: fromCents(totalRefundCents),
        orderStatus: allReturned ? "RETURNED" : "PARTIALLY_RETURNED",
      };
    });
  }

  /* ------------------------------------- Public PII-Free QR Receipt Lookup */
  async lookupPublicReceipt(rawToken: string) {
    const trimmed = rawToken.trim();
    if (trimmed.length < 16 || trimmed.length > 128) {
      throw new NotFoundException("Receipt not found.");
    }
    const tokenHash = createHash("sha256").update(trimmed).digest("hex");
    const rows = await this.prisma.$queryRaw<Array<{ receipt: Record<string, unknown> | null }>>`
      SELECT public_lookup_receipt_by_token_hash(${tokenHash}) AS receipt
    `;
    const receipt = rows[0]?.receipt;
    if (!receipt) {
      throw new NotFoundException("Receipt not found or expired.");
    }
    return receipt;
  }

  /* ----------------------------------------- Live Business Dashboard KPIs */
  async getDashboardSummary(auth: AuthContext) {
    const canSeeProfit = auth.permissions.includes("reports.profit");

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: auth.tenantId },
        select: { currency: true, timezone: true, lowStockThreshold: true },
      });
      const tz = tenant?.timezone ?? "Asia/Colombo";
      const todayKey = dateKeyInTimezone(new Date(), tz);

      const [orders, paymentSums, totalProducts, activeVariants, totalSuppliers, totalCustomers, variantsWithStock] =
        await Promise.all([
          tx.salesOrder.findMany({
            where: { tenantId: auth.tenantId, status: { not: "CANCELLED" } },
            select: {
              id: true,
              invoiceNumber: true,
              orderNumber: true,
              channel: true,
              status: true,
              paymentStatus: true,
              fulfillmentStatus: true,
              customerName: true,
              grandTotal: true,
              refundedTotal: true,
              costTotal: true,
              createdAt: true,
              cashier: { select: { fullName: true } },
              items: {
                select: { productName: true, quantity: true, returnedQuantity: true, unitCost: true, lineTotal: true },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 500,
          }),
          tx.payment.groupBy({
            by: ["method"],
            where: { tenantId: auth.tenantId },
            _sum: { amount: true },
          }),
          tx.product.count({ where: { tenantId: auth.tenantId, status: { not: "ARCHIVED" } } }),
          tx.productVariant.count({
            where: { tenantId: auth.tenantId, isActive: true, product: { status: { not: "ARCHIVED" } } },
          }),
          tx.supplier.count({ where: { tenantId: auth.tenantId, isActive: true } }),
          tx.customer.count({ where: { tenantId: auth.tenantId, isActive: true } }),
          tx.productVariant.findMany({
            where: { tenantId: auth.tenantId, isActive: true, product: { status: "ACTIVE", trackInventory: true } },
            select: {
              reorderPoint: true,
              inventoryBalances: { select: { onHand: true, reserved: true } },
            },
          }),
        ]);

      let todaySalesCents = 0;
      let todayOrders = 0;
      let netSalesCents = 0;
      let returnedSalesCents = 0;
      let totalCostCents = 0;
      const productAgg = new Map<string, { productName: string; unitsSold: number; revenueCents: number }>();
      const dailyMap = new Map<string, { date: string; salesCents: number; orders: number }>();

      for (const o of orders) {
        const grandCents = toCents(o.grandTotal);
        const refundedCents = toCents(o.refundedTotal);
        const netCents = Math.max(0, grandCents - refundedCents);
        netSalesCents += netCents;
        returnedSalesCents += refundedCents;

        const dayKey = dateKeyInTimezone(o.createdAt, tz);
        const dayEntry = dailyMap.get(dayKey) ?? { date: dayKey, salesCents: 0, orders: 0 };
        dayEntry.salesCents += netCents;
        dayEntry.orders += 1;
        dailyMap.set(dayKey, dayEntry);

        if (dayKey === todayKey) {
          todaySalesCents += netCents;
          todayOrders++;
        }

        for (const item of o.items) {
          const netQty = item.quantity - item.returnedQuantity;
          if (netQty <= 0) continue;
          totalCostCents += toCents(item.unitCost) * netQty;
          const prev = productAgg.get(item.productName) ?? {
            productName: item.productName,
            unitsSold: 0,
            revenueCents: 0,
          };
          prev.unitsSold += netQty;
          prev.revenueCents += Math.round((toCents(item.lineTotal) * netQty) / item.quantity);
          productAgg.set(item.productName, prev);
        }
      }

      let cashCollectedCents = 0;
      let cardAndBankCents = 0;
      for (const p of paymentSums) {
        const c = toCents(p._sum.amount ?? 0);
        if (p.method === PaymentMethod.CASH) cashCollectedCents += c;
        else cardAndBankCents += c;
      }

      const dailyTrend = Array.from(dailyMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-7)
        .map((d) => ({
          date: d.date,
          sales: fromCents(d.salesCents),
          orders: d.orders,
        }));

      let lowStockCount = 0;
      let totalUnitsOnHand = 0;
      let totalUnitsReserved = 0;
      const fallbackThr = tenant?.lowStockThreshold ?? 5;
      for (const v of variantsWithStock) {
        const onHand = v.inventoryBalances.reduce((s, b) => s + b.onHand, 0);
        const reserved = v.inventoryBalances.reduce((s, b) => s + b.reserved, 0);
        const available = Math.max(0, onHand - reserved);
        totalUnitsOnHand += onHand;
        totalUnitsReserved += reserved;
        const thr = v.reorderPoint > 0 ? v.reorderPoint : fallbackThr;
        if (available <= thr) lowStockCount++;
      }

      const topSellingProducts = Array.from(productAgg.values())
        .sort((a, b) => b.unitsSold - a.unitsSold)
        .slice(0, 5)
        .map((p) => ({
          productName: p.productName,
          unitsSold: p.unitsSold,
          revenue: fromCents(p.revenueCents),
        }));

      return {
        currency: tenant?.currency ?? "LKR",
        timezone: tz,
        todaySales: fromCents(todaySalesCents),
        todayOrders,
        totalOrders: orders.length,
        netSales: fromCents(netSalesCents),
        cashCollected: fromCents(cashCollectedCents),
        cardAndBankCollected: fromCents(cardAndBankCents),
        returnedSales: fromCents(returnedSalesCents),
        ...(canSeeProfit ? { estimatedGrossProfit: fromCents(netSalesCents - totalCostCents) } : {}),
        totalProducts,
        activeVariants,
        totalSuppliers,
        totalCustomers,
        totalUnitsOnHand,
        totalUnitsReserved,
        lowStockCount,
        recentTransactions: orders.slice(0, 8).map((o) => ({
          id: o.id,
          invoiceNumber: o.invoiceNumber,
          orderNumber: o.orderNumber,
          channel: o.channel,
          status: o.status,
          paymentStatus: o.paymentStatus,
          fulfillmentStatus: o.fulfillmentStatus,
          customerName: o.customerName,
          cashierName: o.cashier?.fullName ?? null,
          grandTotal: Number(o.grandTotal),
          refundedTotal: Number(o.refundedTotal),
          createdAt: o.createdAt,
        })),
        topSellingProducts,
        dailyTrend,
      };
    });
  }
}
