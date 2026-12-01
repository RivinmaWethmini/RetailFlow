import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, StockMovementType } from "@prisma/client";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import {
  CreatePurchaseOrderDto,
  CreateSupplierInvoiceDto,
  ListPurchaseOrdersQueryDto,
  ReceiveGoodsDto,
  RecordSupplierPaymentDto,
  UpsertSupplierVariantCostDto,
} from "./dto/purchases.dto";

function toCents(val: number | Prisma.Decimal): number {
  return Math.round(Number(val) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

@Injectable()
export class PurchasesService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async listPurchaseOrders(auth: AuthContext, query: ListPurchaseOrdersQueryDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const orders = await tx.purchaseOrder.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(query.status ? { status: query.status } : {}),
          ...(query.supplierId ? { supplierId: query.supplierId } : {}),
        },
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          location: { select: { id: true, code: true, name: true } },
          items: { orderBy: { createdAt: "asc" } },
          grns: { orderBy: { receivedAt: "desc" } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      return orders.map((po) => ({
        id: po.id,
        poNumber: po.poNumber,
        status: po.status,
        currency: po.currency,
        supplier: po.supplier,
        location: po.location,
        subtotal: Number(po.subtotal),
        taxTotal: Number(po.taxTotal),
        grandTotal: Number(po.grandTotal),
        expectedDate: po.expectedDate,
        notes: po.notes,
        approvedAt: po.approvedAt,
        createdAt: po.createdAt,
        items: po.items.map((i) => ({
          id: i.id,
          variantId: i.variantId,
          productName: i.productName,
          variantName: i.variantName,
          sku: i.sku,
          orderedQuantity: i.orderedQuantity,
          receivedQuantity: i.receivedQuantity,
          remainingQuantity: Math.max(0, i.orderedQuantity - i.receivedQuantity),
          unitCost: Number(i.unitCost),
          lineTotal: Number(i.lineTotal),
        })),
        grns: po.grns.map((g) => ({
          id: g.id,
          grnNumber: g.grnNumber,
          receivedAt: g.receivedAt,
          notes: g.notes,
          items: g.itemsJson,
        })),
      }));
    });
  }

  async createPurchaseOrder(auth: AuthContext, dto: CreatePurchaseOrderDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [tenant, supplier, location] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true } }),
        tx.supplier.findFirst({ where: { id: dto.supplierId, tenantId: auth.tenantId, isActive: true } }),
        dto.locationId
          ? tx.inventoryLocation.findFirst({ where: { id: dto.locationId, tenantId: auth.tenantId, isActive: true } })
          : tx.inventoryLocation.findFirst({
              where: { tenantId: auth.tenantId, isActive: true },
              orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
            }),
      ]);
      if (!supplier) throw new NotFoundException("Supplier not found.");
      if (!location) throw new NotFoundException("Receiving location not found.");

      const variantIds = Array.from(new Set(dto.items.map((i) => i.variantId)));
      const variants = await tx.productVariant.findMany({
        where: { tenantId: auth.tenantId, id: { in: variantIds } },
        include: { product: { select: { name: true } } },
      });
      const vMap = new Map(variants.map((v) => [v.id, v]));
      if (variants.length !== variantIds.length) {
        throw new BadRequestException("One or more product variants were not found.");
      }

      let subtotalCents = 0;
      const lines = dto.items.map((l) => {
        const v = vMap.get(l.variantId)!;
        const unitCostCents = toCents(l.unitCost);
        const lineTotalCents = unitCostCents * l.orderedQuantity;
        subtotalCents += lineTotalCents;
        return {
          variant: v,
          orderedQuantity: l.orderedQuantity,
          unitCostCents,
          lineTotalCents,
        };
      });

      const count = await tx.purchaseOrder.count({ where: { tenantId: auth.tenantId } });
      const poNumber = `PO-${1001 + count}-${Date.now().toString().slice(-3)}`;
      const approveNow = Boolean(dto.approveImmediately);
      const now = new Date();

      const po = await tx.purchaseOrder.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          supplierId: supplier.id,
          locationId: location.id,
          poNumber,
          status: approveNow ? "APPROVED" : "DRAFT",
          currency: tenant?.currency ?? "LKR",
          subtotal: fromCents(subtotalCents),
          taxTotal: 0,
          grandTotal: fromCents(subtotalCents),
          expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : null,
          notes: dto.notes?.trim() || null,
          createdByUserId: auth.userId,
          approvedByUserId: approveNow ? auth.userId : null,
          approvedAt: approveNow ? now : null,
        },
      });

      const createdItems = [];
      for (const l of lines) {
        const item = await tx.purchaseOrderItem.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            purchaseOrderId: po.id,
            variantId: l.variant.id,
            productName: l.variant.product.name,
            variantName: l.variant.name,
            sku: l.variant.sku,
            orderedQuantity: l.orderedQuantity,
            unitCost: fromCents(l.unitCostCents),
            lineTotal: fromCents(l.lineTotalCents),
          },
        });
        createdItems.push(item);

        // Maintain supplier-specific variant cost
        await tx.supplierVariantCost.upsert({
          where: {
            tenantId_supplierId_variantId: {
              tenantId: auth.tenantId,
              supplierId: supplier.id,
              variantId: l.variant.id,
            },
          },
          update: { unitCost: fromCents(l.unitCostCents) },
          create: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            supplierId: supplier.id,
            variantId: l.variant.id,
            unitCost: fromCents(l.unitCostCents),
            leadTimeDays: supplier.leadTimeDays,
          },
        });
      }

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "purchases.po_created",
        resourceType: "purchase_order",
        resourceId: po.id,
        requestId,
        metadata: { poNumber, supplierName: supplier.name, grandTotal: fromCents(subtotalCents) },
      });

      return {
        id: po.id,
        poNumber: po.poNumber,
        status: po.status,
        grandTotal: Number(po.grandTotal),
        items: createdItems.map((i) => ({
          id: i.id,
          variantId: i.variantId,
          orderedQuantity: i.orderedQuantity,
          unitCost: Number(i.unitCost),
        })),
      };
    });
  }

  async approvePurchaseOrder(auth: AuthContext, poId: string, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const po = await tx.purchaseOrder.findFirst({ where: { id: poId, tenantId: auth.tenantId } });
      if (!po) throw new NotFoundException("Purchase order not found.");
      if (po.status === "APPROVED") return { id: po.id, poNumber: po.poNumber, status: po.status };
      if (po.status !== "DRAFT") {
        throw new BadRequestException("Only draft purchase orders can be approved.");
      }

      const updated = await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: "APPROVED", approvedByUserId: auth.userId, approvedAt: new Date() },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "purchases.po_approved",
        resourceType: "purchase_order",
        resourceId: po.id,
        requestId,
        metadata: { poNumber: po.poNumber },
      });

      return { id: updated.id, poNumber: updated.poNumber, status: updated.status };
    });
  }

  async cancelPurchaseOrder(auth: AuthContext, poId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const po = await tx.purchaseOrder.findFirst({ where: { id: poId, tenantId: auth.tenantId } });
      if (!po) throw new NotFoundException("Purchase order not found.");
      if (po.status === "PARTIALLY_RECEIVED" || po.status === "RECEIVED") {
        throw new BadRequestException("Purchase orders with received goods cannot be cancelled.");
      }
      const updated = await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: "CANCELLED" },
      });
      return { id: updated.id, poNumber: updated.poNumber, status: updated.status };
    });
  }

  /* -------------------------------------- Idempotent Partial Goods Receiving */
  async receiveGoods(auth: AuthContext, poId: string, dto: ReceiveGoodsDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existingGrn = await tx.goodsReceivedNote.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: auth.tenantId, idempotencyKey: dto.idempotencyKey } },
      });
      if (existingGrn) {
        return {
          grnId: existingGrn.id,
          grnNumber: existingGrn.grnNumber,
          purchaseOrderId: existingGrn.purchaseOrderId,
          idempotentReplay: true,
        };
      }

      const po = await tx.purchaseOrder.findFirst({
        where: { id: poId, tenantId: auth.tenantId },
        include: { items: true },
      });
      if (!po) throw new NotFoundException("Purchase order not found.");
      if (po.status !== "APPROVED" && po.status !== "PARTIALLY_RECEIVED") {
        throw new BadRequestException("Purchase order must be approved before receiving goods.");
      }

      const itemById = new Map(po.items.map((i) => [i.id, i]));
      const plan: Array<{
        poItem: (typeof po.items)[number];
        quantity: number;
        unitCost: number;
      }> = [];

      for (const reqLine of dto.items) {
        const poItem = itemById.get(reqLine.purchaseOrderItemId);
        if (!poItem) throw new NotFoundException("Purchase order line item not found.");
        const remaining = poItem.orderedQuantity - poItem.receivedQuantity;
        if (reqLine.quantity > remaining) {
          throw new BadRequestException(
            `Cannot receive ${reqLine.quantity} units of ${poItem.productName}; only ${remaining} remaining on ${po.poNumber}.`,
          );
        }
        plan.push({
          poItem,
          quantity: reqLine.quantity,
          unitCost: reqLine.unitCost !== undefined ? reqLine.unitCost : Number(poItem.unitCost),
        });
      }

      const sortedPlan = [...plan].sort((a, b) => a.poItem.variantId.localeCompare(b.poItem.variantId));
      const grnNumber = `GRN-${Date.now().toString().slice(-6)}`;

      const grn = await tx.goodsReceivedNote.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          purchaseOrderId: po.id,
          locationId: po.locationId,
          grnNumber,
          idempotencyKey: dto.idempotencyKey,
          itemsJson: sortedPlan.map((p) => ({
            purchaseOrderItemId: p.poItem.id,
            sku: p.poItem.sku,
            productName: p.poItem.productName,
            quantity: p.quantity,
            unitCost: p.unitCost,
          })) as unknown as Prisma.InputJsonValue,
          notes: dto.notes?.trim() || null,
          receivedByUserId: auth.userId,
        },
      });

      for (const line of sortedPlan) {
        await tx.$executeRaw`
          INSERT INTO "inventory_balances" ("id", "tenant_id", "variant_id", "location_id", "on_hand", "reserved", "updated_at")
          VALUES (${randomUUID()}::uuid, ${auth.tenantId}::uuid, ${line.poItem.variantId}::uuid, ${po.locationId}::uuid, 0, 0, NOW())
          ON CONFLICT ("tenant_id", "variant_id", "location_id") DO NOTHING
        `;
        const balRows = await tx.$queryRaw<Array<{ id: string; on_hand: number }>>`
          SELECT "id", "on_hand"
          FROM "inventory_balances"
          WHERE "tenant_id" = ${auth.tenantId}::uuid
            AND "variant_id" = ${line.poItem.variantId}::uuid
            AND "location_id" = ${po.locationId}::uuid
          FOR UPDATE
        `;
        const bal = balRows[0]!;
        const nextOnHand = bal.on_hand + line.quantity;

        await tx.inventoryBalance.update({
          where: { id: bal.id },
          data: { onHand: nextOnHand },
        });

        await tx.stockMovement.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            variantId: line.poItem.variantId,
            locationId: po.locationId,
            supplierId: po.supplierId,
            movementType: StockMovementType.STOCK_RECEIPT,
            quantityDelta: line.quantity,
            balanceAfter: nextOnHand,
            unitCost: line.unitCost,
            referenceType: "goods_received_note",
            referenceId: grnNumber,
            reason: `Received via ${grnNumber} (${po.poNumber})`,
            actorUserId: auth.userId,
          },
        });

        await tx.purchaseOrderItem.update({
          where: { id: line.poItem.id },
          data: { receivedQuantity: line.poItem.receivedQuantity + line.quantity },
        });

        await tx.supplierVariantCost.upsert({
          where: {
            tenantId_supplierId_variantId: {
              tenantId: auth.tenantId,
              supplierId: po.supplierId,
              variantId: line.poItem.variantId,
            },
          },
          update: { unitCost: line.unitCost },
          create: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            supplierId: po.supplierId,
            variantId: line.poItem.variantId,
            unitCost: line.unitCost,
          },
        });
      }

      const refreshedItems = await tx.purchaseOrderItem.findMany({
        where: { tenantId: auth.tenantId, purchaseOrderId: po.id },
      });
      const allReceived = refreshedItems.every((i) => i.receivedQuantity >= i.orderedQuantity);
      const nextStatus = allReceived ? "RECEIVED" : "PARTIALLY_RECEIVED";

      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: nextStatus },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "purchases.goods_received",
        resourceType: "goods_received_note",
        resourceId: grn.id,
        requestId,
        metadata: { poNumber: po.poNumber, grnNumber, nextStatus },
      });

      return {
        grnId: grn.id,
        grnNumber: grn.grnNumber,
        purchaseOrderId: po.id,
        purchaseOrderStatus: nextStatus,
        idempotentReplay: false,
      };
    });
  }

  /* ------------------------------ Supplier Invoices, Payments & Balances */
  async listSupplierInvoices(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const invoices = await tx.supplierInvoice.findMany({
        where: { tenantId: auth.tenantId },
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          purchaseOrder: { select: { id: true, poNumber: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      const now = Date.now();
      return invoices.map((inv) => {
        const total = Number(inv.totalAmount);
        const paid = Number(inv.paidAmount);
        const balance = Number(Math.max(0, total - paid).toFixed(2));
        const isOverdue = Boolean(inv.dueDate && balance > 0 && inv.dueDate.getTime() < now);
        return {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          supplier: inv.supplier,
          purchaseOrder: inv.purchaseOrder,
          issueDate: inv.issueDate,
          dueDate: inv.dueDate,
          totalAmount: total,
          paidAmount: paid,
          outstandingBalance: balance,
          status: inv.status,
          isOverdue,
          notes: inv.notes,
        };
      });
    });
  }

  async createSupplierInvoice(auth: AuthContext, dto: CreateSupplierInvoiceDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id: dto.supplierId, tenantId: auth.tenantId },
      });
      if (!supplier) throw new NotFoundException("Supplier not found.");

      const dup = await tx.supplierInvoice.findFirst({
        where: { tenantId: auth.tenantId, invoiceNumber: dto.invoiceNumber },
      });
      if (dup) throw new ConflictException(`Supplier invoice "${dto.invoiceNumber}" already exists.`);

      const created = await tx.supplierInvoice.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          supplierId: supplier.id,
          purchaseOrderId: dto.purchaseOrderId ?? null,
          invoiceNumber: dto.invoiceNumber,
          issueDate: dto.issueDate ? new Date(dto.issueDate) : new Date(),
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
          totalAmount: dto.totalAmount,
          paidAmount: 0,
          status: "UNPAID",
          notes: dto.notes?.trim() || null,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "purchases.supplier_invoice_created",
        resourceType: "supplier_invoice",
        resourceId: created.id,
        requestId,
        metadata: { invoiceNumber: created.invoiceNumber, totalAmount: dto.totalAmount },
      });

      return {
        id: created.id,
        invoiceNumber: created.invoiceNumber,
        totalAmount: Number(created.totalAmount),
        status: created.status,
      };
    });
  }

  async recordSupplierPayment(auth: AuthContext, dto: RecordSupplierPaymentDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.supplierPayment.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: auth.tenantId, idempotencyKey: dto.idempotencyKey } },
      });
      if (existing) {
        return {
          paymentId: existing.id,
          amount: Number(existing.amount),
          idempotentReplay: true,
        };
      }

      const supplier = await tx.supplier.findFirst({
        where: { id: dto.supplierId, tenantId: auth.tenantId },
      });
      if (!supplier) throw new NotFoundException("Supplier not found.");

      const payCents = toCents(dto.amount);
      if (dto.supplierInvoiceId) {
        const inv = await tx.supplierInvoice.findFirst({
          where: { id: dto.supplierInvoiceId, tenantId: auth.tenantId, supplierId: supplier.id },
        });
        if (!inv) throw new NotFoundException("Supplier invoice not found.");
        const remainingCents = toCents(inv.totalAmount) - toCents(inv.paidAmount);
        if (payCents > remainingCents) {
          throw new BadRequestException(
            `Payment exceeds remaining invoice balance (${fromCents(remainingCents)}).`,
          );
        }
        const nextPaidCents = toCents(inv.paidAmount) + payCents;
        const nextStatus = nextPaidCents >= toCents(inv.totalAmount) ? "PAID" : "PARTIALLY_PAID";
        await tx.supplierInvoice.update({
          where: { id: inv.id },
          data: { paidAmount: fromCents(nextPaidCents), status: nextStatus },
        });
      }

      const payment = await tx.supplierPayment.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          supplierId: supplier.id,
          supplierInvoiceId: dto.supplierInvoiceId ?? null,
          method: dto.method,
          amount: fromCents(payCents),
          reference: dto.reference?.trim() || null,
          idempotencyKey: dto.idempotencyKey,
          notes: dto.notes?.trim() || null,
          recordedByUserId: auth.userId,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "purchases.supplier_payment_recorded",
        resourceType: "supplier_payment",
        resourceId: payment.id,
        requestId,
        metadata: { supplierName: supplier.name, amount: fromCents(payCents), method: dto.method },
      });

      return {
        paymentId: payment.id,
        amount: Number(payment.amount),
        method: payment.method,
        idempotentReplay: false,
      };
    });
  }

  async getSupplierBalances(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const suppliers = await tx.supplier.findMany({
        where: { tenantId: auth.tenantId, isActive: true },
        include: {
          supplierInvoices: { select: { totalAmount: true, paidAmount: true, dueDate: true, status: true } },
          supplierPayments: { select: { amount: true } },
          _count: { select: { purchaseOrders: true } },
        },
        orderBy: { name: "asc" },
      });

      const now = Date.now();
      return suppliers.map((s) => {
        const invoicedCents = s.supplierInvoices.reduce((sum, i) => sum + toCents(i.totalAmount), 0);
        const paidCents = s.supplierPayments.reduce((sum, p) => sum + toCents(p.amount), 0);
        const outstandingCents = Math.max(0, invoicedCents - paidCents);
        const overdueInvoices = s.supplierInvoices.filter(
          (i) => i.status !== "PAID" && i.dueDate && i.dueDate.getTime() < now,
        ).length;
        return {
          supplierId: s.id,
          code: s.code,
          name: s.name,
          poCount: s._count.purchaseOrders,
          totalInvoiced: fromCents(invoicedCents),
          totalPaid: fromCents(paidCents),
          outstandingBalance: fromCents(outstandingCents),
          overdueInvoices,
        };
      });
    });
  }

  async listSupplierVariantCosts(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const rows = await tx.supplierVariantCost.findMany({
        where: { tenantId: auth.tenantId },
        include: {
          supplier: { select: { id: true, code: true, name: true } },
          variant: {
            select: {
              id: true,
              sku: true,
              name: true,
              product: { select: { name: true } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 200,
      });

      return rows.map((r) => ({
        id: r.id,
        supplier: r.supplier,
        variantId: r.variantId,
        sku: r.variant.sku,
        productName: r.variant.product.name,
        variantName: r.variant.name,
        supplierSku: r.supplierSku,
        unitCost: Number(r.unitCost),
        leadTimeDays: r.leadTimeDays,
        isPreferred: r.isPreferred,
        updatedAt: r.updatedAt,
      }));
    });
  }

  async upsertSupplierVariantCost(auth: AuthContext, dto: UpsertSupplierVariantCostDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [sup, variant] = await Promise.all([
        tx.supplier.findFirst({ where: { id: dto.supplierId, tenantId: auth.tenantId } }),
        tx.productVariant.findFirst({ where: { id: dto.variantId, tenantId: auth.tenantId } }),
      ]);
      if (!sup) throw new NotFoundException("Supplier not found.");
      if (!variant) throw new NotFoundException("Product variant not found.");

      const saved = await tx.supplierVariantCost.upsert({
        where: {
          tenantId_supplierId_variantId: {
            tenantId: auth.tenantId,
            supplierId: sup.id,
            variantId: variant.id,
          },
        },
        update: {
          unitCost: dto.unitCost,
          ...(dto.supplierSku !== undefined ? { supplierSku: dto.supplierSku.trim() || null } : {}),
          ...(dto.leadTimeDays !== undefined ? { leadTimeDays: dto.leadTimeDays } : {}),
          ...(dto.isPreferred !== undefined ? { isPreferred: dto.isPreferred } : {}),
        },
        create: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          supplierId: sup.id,
          variantId: variant.id,
          supplierSku: dto.supplierSku?.trim() || null,
          unitCost: dto.unitCost,
          leadTimeDays: dto.leadTimeDays ?? sup.leadTimeDays,
          isPreferred: Boolean(dto.isPreferred),
        },
      });

      return {
        id: saved.id,
        supplierId: saved.supplierId,
        variantId: saved.variantId,
        unitCost: Number(saved.unitCost),
        isPreferred: saved.isPreferred,
      };
    });
  }
}
