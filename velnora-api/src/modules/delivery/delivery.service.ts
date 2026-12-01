import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { FulfillmentStatus, Prisma, ShipmentStatus, StockMovementType } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import { LocalStorageAdapter } from "../media/storage.adapter";
import {
  AppendShipmentEventDto,
  ConfirmPackedDto,
  CreateCourierDto,
  CreateShipmentDto,
  DispatchShipmentDto,
  ListShipmentsQueryDto,
  UpdateCourierDto,
  VerifyScanDto,
} from "./dto/delivery.dto";

const ALLOWED_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  PACKING: ["PACKED", "CANCELLED"],
  PACKED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED_DELIVERY", "RETURNED"],
  IN_TRANSIT: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED_DELIVERY", "RETURNED"],
  OUT_FOR_DELIVERY: ["OUT_FOR_DELIVERY", "DELIVERED", "FAILED_DELIVERY", "RETURNED"],
  FAILED_DELIVERY: ["IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "RETURNED"],
  DELIVERED: ["RETURNED"],
  RETURNED: [],
  CANCELLED: [],
};

interface LockedBalanceRow {
  id: string;
  on_hand: number;
  reserved: number;
}

function deriveOrderFulfillmentStatus(
  items: Array<{ quantity: number; shippedQuantity: number }>,
  activeShipments: Array<{ status: ShipmentStatus }>,
): FulfillmentStatus {
  if (activeShipments.length === 0) return "CONFIRMED";
  const allShipped = items.every((i) => i.shippedQuantity >= i.quantity);
  const anyShipped = items.some((i) => i.shippedQuantity > 0);
  const statuses = activeShipments.map((s) => s.status);

  if (allShipped && statuses.every((s) => s === "DELIVERED")) return "DELIVERED";
  if (statuses.every((s) => s === "RETURNED")) return "RETURNED";
  if (statuses.some((s) => s === "FAILED_DELIVERY")) return "FAILED_DELIVERY";
  if (statuses.some((s) => s === "OUT_FOR_DELIVERY")) return "OUT_FOR_DELIVERY";
  if (statuses.some((s) => s === "IN_TRANSIT")) return "IN_TRANSIT";
  if (anyShipped && !allShipped) return "PARTIALLY_SHIPPED";
  if (allShipped && statuses.some((s) => s === "SHIPPED")) return "SHIPPED";
  if (statuses.some((s) => s === "PACKED")) return "PACKED";
  return "CONFIRMED";
}

@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
    private readonly storage: LocalStorageAdapter,
  ) {}

  /* --------------------------------------------------------------- Couriers */
  async listCouriers(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const couriers = await tx.courier.findMany({
        where: { tenantId: auth.tenantId },
        include: { _count: { select: { shipments: true } } },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
      });
      return couriers.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        contactName: c.contactName,
        phone: c.phone,
        trackingUrlTemplate: c.trackingUrlTemplate,
        defaultRate: Number(c.defaultRate),
        isActive: c.isActive,
        shipmentCount: c._count.shipments,
        createdAt: c.createdAt,
      }));
    });
  }

  async createCourier(auth: AuthContext, dto: CreateCourierDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.courier.findFirst({
        where: { tenantId: auth.tenantId, code: dto.code },
      });
      if (existing) {
        throw new ConflictException(`Courier code "${dto.code}" is already in use.`);
      }
      const created = await tx.courier.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          code: dto.code,
          name: dto.name,
          contactName: dto.contactName?.trim() || null,
          phone: dto.phone?.trim() || null,
          trackingUrlTemplate: dto.trackingUrlTemplate?.trim() || null,
          defaultRate: dto.defaultRate ?? 0,
        },
      });
      return {
        id: created.id,
        code: created.code,
        name: created.name,
        defaultRate: Number(created.defaultRate),
        isActive: created.isActive,
      };
    });
  }

  async updateCourier(auth: AuthContext, courierId: string, dto: UpdateCourierDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.courier.findFirst({
        where: { id: courierId, tenantId: auth.tenantId },
      });
      if (!existing) throw new NotFoundException("Courier not found.");

      const updated = await tx.courier.update({
        where: { id: courierId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.contactName !== undefined ? { contactName: dto.contactName.trim() || null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
          ...(dto.trackingUrlTemplate !== undefined
            ? { trackingUrlTemplate: dto.trackingUrlTemplate.trim() || null }
            : {}),
          ...(dto.defaultRate !== undefined ? { defaultRate: dto.defaultRate } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });
      return {
        id: updated.id,
        code: updated.code,
        name: updated.name,
        defaultRate: Number(updated.defaultRate),
        isActive: updated.isActive,
      };
    });
  }

  /* ---------------------------------------------------------- Packing Queue */
  async listPackingQueue(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const orders = await tx.salesOrder.findMany({
        where: {
          tenantId: auth.tenantId,
          status: "CONFIRMED",
          fulfillmentStatus: { in: ["CONFIRMED", "PACKED", "PARTIALLY_SHIPPED"] },
        },
        include: {
          items: {
            include: {
              variant: { select: { barcode: true } },
              shipmentItems: {
                where: { shipment: { status: { not: "CANCELLED" } } },
                select: { quantity: true },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          shipments: {
            where: { status: { not: "CANCELLED" } },
            select: { id: true, parcelNumber: true, status: true, trackingNumber: true },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
        take: 100,
      });

      return orders.map((o) => {
        const items = o.items.map((i) => {
          const allocated = i.shipmentItems.reduce((s, si) => s + si.quantity, 0);
          const unallocated = Math.max(0, i.quantity - allocated);
          return {
            orderItemId: i.id,
            productName: i.productName,
            variantName: i.variantName,
            sku: i.sku,
            barcode: i.variant.barcode,
            quantity: i.quantity,
            allocatedQuantity: allocated,
            unallocatedQuantity: unallocated,
            shippedQuantity: i.shippedQuantity,
          };
        });
        return {
          orderId: o.id,
          orderNumber: o.orderNumber,
          invoiceNumber: o.invoiceNumber,
          channel: o.channel,
          fulfillmentStatus: o.fulfillmentStatus,
          paymentStatus: o.paymentStatus,
          customerName: o.customerName,
          customerPhone: o.customerPhone,
          shippingAddressSnapshot: o.shippingAddressSnapshot,
          codAmount: Number(o.codAmount),
          expectedDeliveryDate: o.expectedDeliveryDate,
          createdAt: o.createdAt,
          hasUnallocatedItems: items.some((i) => i.unallocatedQuantity > 0),
          items,
          shipments: o.shipments,
        };
      });
    });
  }

  /* ------------------------------------------------------ Parcels & Shipments */
  async listShipments(auth: AuthContext, query: ListShipmentsQueryDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const search = query.search?.trim();
      const shipments = await tx.shipment.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(query.status ? { status: query.status } : {}),
          ...(query.courierId ? { courierId: query.courierId } : {}),
          ...(search
            ? {
                OR: [
                  { parcelNumber: { contains: search, mode: "insensitive" } },
                  { trackingNumber: { contains: search, mode: "insensitive" } },
                  { order: { orderNumber: { contains: search, mode: "insensitive" } } },
                  { order: { customerName: { contains: search, mode: "insensitive" } } },
                ],
              }
            : {}),
        },
        include: {
          courier: { select: { id: true, code: true, name: true, trackingUrlTemplate: true } },
          order: {
            select: {
              id: true,
              orderNumber: true,
              invoiceNumber: true,
              channel: true,
              customerName: true,
              customerPhone: true,
              currency: true,
              grandTotal: true,
              shippingAddressSnapshot: true,
              trackingTokens: {
                where: { revokedAt: null },
                select: { id: true, createdAt: true },
                take: 1,
              },
            },
          },
          items: {
            include: {
              orderItem: {
                select: {
                  id: true,
                  productName: true,
                  variantName: true,
                  sku: true,
                  variant: { select: { barcode: true } },
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
          events: {
            orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
            take: 20,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      return shipments.map((s) => ({
        id: s.id,
        orderId: s.orderId,
        orderNumber: s.order.orderNumber,
        invoiceNumber: s.order.invoiceNumber,
        channel: s.order.channel,
        customerName: s.order.customerName,
        customerPhone: s.order.customerPhone,
        currency: s.order.currency,
        parcelNumber: s.parcelNumber,
        trackingNumber: s.trackingNumber,
        status: s.status,
        courier: s.courier,
        estimatedDeliveryStart: s.estimatedDeliveryStart,
        estimatedDeliveryEnd: s.estimatedDeliveryEnd,
        weightGrams: s.weightGrams,
        packingNotes: s.packingNotes,
        packedAt: s.packedAt,
        shippedAt: s.shippedAt,
        deliveredAt: s.deliveredAt,
        codAmount: Number(s.codAmount),
        codSettlementStatus: s.codSettlementStatus,
        hasActiveTrackingLink: s.order.trackingTokens.length > 0,
        shippingAddressSnapshot: s.order.shippingAddressSnapshot,
        items: s.items.map((si) => ({
          id: si.id,
          orderItemId: si.orderItemId,
          productName: si.orderItem.productName,
          variantName: si.orderItem.variantName,
          sku: si.orderItem.sku,
          barcode: si.orderItem.variant.barcode,
          quantity: si.quantity,
          verifiedQuantity: si.verifiedQuantity,
          isVerified: si.verifiedQuantity >= si.quantity,
        })),
        events: s.events.map((ev) => ({
          id: ev.id,
          status: ev.status,
          title: ev.title,
          description: ev.description,
          locationLabel: ev.locationLabel,
          occurredAt: ev.occurredAt,
        })),
        createdAt: s.createdAt,
      }));
    });
  }

  async createShipment(auth: AuthContext, orderId: string, dto: CreateShipmentDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
        include: {
          tenant: { select: { name: true, businessPhone: true, businessAddress: true } },
          items: {
            include: {
              shipmentItems: {
                where: { shipment: { status: { not: "CANCELLED" } } },
                select: { quantity: true },
              },
            },
          },
          shipments: { select: { id: true } },
        },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status !== "CONFIRMED") {
        throw new BadRequestException("Only confirmed orders can be prepared for packing and shipping.");
      }

      const itemById = new Map(order.items.map((i) => [i.id, i]));
      const allocationPlan: Array<{ orderItem: (typeof order.items)[number]; quantity: number }> = [];

      if (dto.items && dto.items.length > 0) {
        for (const reqItem of dto.items) {
          const orderItem = itemById.get(reqItem.orderItemId);
          if (!orderItem) throw new NotFoundException("Order item not found.");
          const allocated = orderItem.shipmentItems.reduce((s, si) => s + si.quantity, 0);
          const unallocated = orderItem.quantity - allocated;
          if (reqItem.quantity > unallocated) {
            throw new BadRequestException(
              `Cannot pack ${reqItem.quantity} units of ${orderItem.productName}; only ${unallocated} unallocated.`,
            );
          }
          allocationPlan.push({ orderItem, quantity: reqItem.quantity });
        }
      } else {
        for (const orderItem of order.items) {
          const allocated = orderItem.shipmentItems.reduce((s, si) => s + si.quantity, 0);
          const unallocated = orderItem.quantity - allocated;
          if (unallocated > 0) {
            allocationPlan.push({ orderItem, quantity: unallocated });
          }
        }
      }

      if (allocationPlan.length === 0) {
        throw new BadRequestException("All items in this order are already assigned to parcels.");
      }

      let courierName: string | null = null;
      if (dto.courierId) {
        const courier = await tx.courier.findFirst({
          where: { id: dto.courierId, tenantId: auth.tenantId, isActive: true },
        });
        if (!courier) throw new NotFoundException("Courier not found.");
        courierName = courier.name;
      }

      const parcelSeq = order.shipments.length + 1;
      const baseCode = order.orderNumber.replace(/^ORD-/, "");
      const parcelNumber = `PCL-${baseCode}-${parcelSeq}`;

      const defaultCod = parcelSeq === 1 ? Number(order.codAmount) : 0;
      const codAmount = dto.codAmount !== undefined ? dto.codAmount : defaultCod;

      const labelData = {
        storeName: order.tenant.name,
        storePhone: order.tenant.businessPhone,
        storeAddress: order.tenant.businessAddress,
        orderNumber: order.orderNumber,
        parcelNumber,
        courierName,
        trackingNumber: null,
        recipientName: order.customerName,
        recipientPhone: order.customerPhone,
        shippingAddress: order.shippingAddressSnapshot,
        codAmount,
        currency: order.currency,
        items: allocationPlan.map((p) => ({
          productName: p.orderItem.productName,
          variantName: p.orderItem.variantName,
          sku: p.orderItem.sku,
          quantity: p.quantity,
        })),
      };

      const shipmentId = randomUUID();
      const shipment = await tx.shipment.create({
        data: {
          id: shipmentId,
          tenantId: auth.tenantId,
          orderId: order.id,
          courierId: dto.courierId ?? null,
          parcelNumber,
          status: "PACKING",
          packingNotes: dto.packingNotes?.trim() || null,
          codAmount,
          codSettlementStatus: codAmount > 0 ? "PENDING" : "NOT_APPLICABLE",
          shippingLabelData: labelData as unknown as Prisma.InputJsonValue,
        },
      });

      const createdItems = [];
      for (const plan of allocationPlan) {
        const si = await tx.shipmentItem.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            shipmentId: shipment.id,
            orderItemId: plan.orderItem.id,
            quantity: plan.quantity,
            verifiedQuantity: 0,
          },
        });
        createdItems.push(si);
      }

      await tx.shipmentEvent.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          shipmentId: shipment.id,
          status: "PACKING",
          title: "Packing started",
          description: `Parcel ${parcelNumber} created with ${allocationPlan.reduce((s, p) => s + p.quantity, 0)} item(s).`,
          actorUserId: auth.userId,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "delivery.shipment_created",
        resourceType: "shipment",
        resourceId: shipment.id,
        requestId,
        metadata: { orderId: order.id, parcelNumber, itemCount: createdItems.length },
      });

      return {
        id: shipment.id,
        parcelNumber: shipment.parcelNumber,
        status: shipment.status,
        codAmount: Number(shipment.codAmount),
        items: createdItems.map((si) => ({
          id: si.id,
          orderItemId: si.orderItemId,
          quantity: si.quantity,
          verifiedQuantity: si.verifiedQuantity,
        })),
      };
    });
  }

  /* -------------------------------------------- Barcode / SKU Verification */
  async verifyScan(auth: AuthContext, shipmentId: string, dto: VerifyScanDto) {
    if (!dto.code && !dto.shipmentItemId) {
      throw new BadRequestException("Provide a scanned barcode/SKU or item ID to verify.");
    }

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, tenantId: auth.tenantId },
        include: {
          items: {
            include: {
              orderItem: {
                select: {
                  sku: true,
                  productName: true,
                  variantName: true,
                  variant: { select: { barcode: true } },
                },
              },
            },
          },
        },
      });
      if (!shipment) throw new NotFoundException("Parcel not found.");
      if (shipment.status !== "PACKING") {
        throw new BadRequestException("Items can only be verified while the parcel is in packing.");
      }

      const codeUpper = dto.code?.trim().toUpperCase();
      const target = dto.shipmentItemId
        ? shipment.items.find((i) => i.id === dto.shipmentItemId)
        : shipment.items.find((i) => {
            const skuMatch = i.orderItem.sku.toUpperCase() === codeUpper;
            const barcodeMatch = i.orderItem.variant.barcode?.toUpperCase() === codeUpper;
            return (skuMatch || barcodeMatch) && i.verifiedQuantity < i.quantity;
          }) ??
          shipment.items.find((i) => {
            const skuMatch = i.orderItem.sku.toUpperCase() === codeUpper;
            const barcodeMatch = i.orderItem.variant.barcode?.toUpperCase() === codeUpper;
            return skuMatch || barcodeMatch;
          });

      if (!target) {
        throw new BadRequestException(`Scanned code "${dto.code}" does not match any item in this parcel.`);
      }
      if (target.verifiedQuantity >= target.quantity) {
        throw new BadRequestException(
          `All ${target.quantity} unit(s) of ${target.orderItem.productName} are already verified.`,
        );
      }

      const increment = dto.quantity ?? 1;
      const nextVerified = Math.min(target.quantity, target.verifiedQuantity + increment);
      await tx.shipmentItem.update({
        where: { id: target.id },
        data: {
          verifiedQuantity: nextVerified,
          verifiedAt: nextVerified >= target.quantity ? new Date() : null,
        },
      });

      const refreshedItems = shipment.items.map((i) =>
        i.id === target.id ? { ...i, verifiedQuantity: nextVerified } : i,
      );
      const allVerified = refreshedItems.every((i) => i.verifiedQuantity >= i.quantity);

      return {
        shipmentId: shipment.id,
        matchedItemId: target.id,
        sku: target.orderItem.sku,
        verifiedQuantity: nextVerified,
        requiredQuantity: target.quantity,
        allVerified,
      };
    });
  }

  /* --------------------------------------------------------- Confirm Packed */
  async confirmPacked(auth: AuthContext, shipmentId: string, dto: ConfirmPackedDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, tenantId: auth.tenantId },
        include: { items: true },
      });
      if (!shipment) throw new NotFoundException("Parcel not found.");
      if (shipment.status !== "PACKING") {
        throw new BadRequestException("Only parcels currently being packed can be marked packed.");
      }

      const now = new Date();
      if (dto.verifyAllItems) {
        for (const item of shipment.items) {
          if (item.verifiedQuantity < item.quantity) {
            await tx.shipmentItem.update({
              where: { id: item.id },
              data: { verifiedQuantity: item.quantity, verifiedAt: now },
            });
          }
        }
      } else {
        const unverified = shipment.items.find((i) => i.verifiedQuantity < i.quantity);
        if (unverified) {
          throw new BadRequestException(
            "Verify all items in the packing checklist before confirming this parcel as packed.",
          );
        }
      }

      const updated = await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: "PACKED",
          packedByUserId: auth.userId,
          packedAt: now,
          ...(dto.weightGrams !== undefined ? { weightGrams: dto.weightGrams } : {}),
          ...(dto.packingNotes !== undefined ? { packingNotes: dto.packingNotes.trim() || null } : {}),
        },
      });

      await tx.shipmentEvent.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          shipmentId: shipment.id,
          status: "PACKED",
          title: "Parcel packed & sealed",
          description: dto.packingNotes?.trim() || "All items checked and parcel sealed for courier handover.",
          actorUserId: auth.userId,
          occurredAt: now,
        },
      });

      const [orderItems, activeShipments] = await Promise.all([
        tx.salesOrderItem.findMany({
          where: { tenantId: auth.tenantId, orderId: shipment.orderId },
          select: { quantity: true, shippedQuantity: true },
        }),
        tx.shipment.findMany({
          where: { tenantId: auth.tenantId, orderId: shipment.orderId, status: { not: "CANCELLED" } },
          select: { status: true },
        }),
      ]);
      const nextFulfillment = deriveOrderFulfillmentStatus(orderItems, activeShipments);
      await tx.salesOrder.update({
        where: { id: shipment.orderId },
        data: { fulfillmentStatus: nextFulfillment },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "delivery.shipment_packed",
        resourceType: "shipment",
        resourceId: shipment.id,
        requestId,
        metadata: { parcelNumber: shipment.parcelNumber },
      });

      return {
        id: updated.id,
        parcelNumber: updated.parcelNumber,
        status: updated.status,
        packedAt: updated.packedAt,
        orderFulfillmentStatus: nextFulfillment,
      };
    });
  }

  /* ----------------------------- Dispatch Parcel (Reserved -> SALE_DEDUCTION) */
  async dispatchShipment(auth: AuthContext, shipmentId: string, dto: DispatchShipmentDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, tenantId: auth.tenantId },
        include: {
          order: { select: { id: true, orderNumber: true, locationId: true, invoiceNumber: true } },
          items: {
            include: {
              orderItem: {
                include: {
                  variant: { include: { product: { select: { trackInventory: true } } } },
                },
              },
            },
          },
        },
      });
      if (!shipment) throw new NotFoundException("Parcel not found.");
      if (shipment.status !== "PACKED") {
        throw new BadRequestException("Confirm packing before dispatching this parcel.");
      }

      let courierName: string | null = null;
      const courierId = dto.courierId ?? shipment.courierId ?? null;
      if (courierId) {
        const courier = await tx.courier.findFirst({
          where: { id: courierId, tenantId: auth.tenantId, isActive: true },
        });
        if (!courier) throw new NotFoundException("Selected courier was not found.");
        courierName = courier.name;
      }

      // Deterministic lock ordering by variantId to prevent deadlocks & double deduction
      const sortedItems = [...shipment.items].sort((a, b) =>
        a.orderItem.variantId.localeCompare(b.orderItem.variantId),
      );

      for (const si of sortedItems) {
        const oi = si.orderItem;
        if (oi.variant.product.trackInventory) {
          const balRows = await tx.$queryRaw<LockedBalanceRow[]>`
            SELECT "id", "on_hand", "reserved"
            FROM "inventory_balances"
            WHERE "tenant_id" = ${auth.tenantId}::uuid
              AND "variant_id" = ${oi.variantId}::uuid
              AND "location_id" = ${shipment.order.locationId}::uuid
            FOR UPDATE
          `;
          const bal = balRows[0];
          if (!bal || bal.on_hand < si.quantity) {
            throw new ConflictException(
              `Insufficient physical stock on hand to dispatch ${oi.productName} (${oi.variantName}).`,
            );
          }

          const consumeReserved = Math.min(si.quantity, oi.reservedQuantity, bal.reserved);
          const nextOnHand = bal.on_hand - si.quantity;
          const nextReserved = bal.reserved - consumeReserved;

          await tx.inventoryBalance.update({
            where: { id: bal.id },
            data: { onHand: nextOnHand, reserved: nextReserved },
          });

          await tx.stockMovement.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              variantId: oi.variantId,
              locationId: shipment.order.locationId,
              movementType: StockMovementType.SALE_DEDUCTION,
              quantityDelta: -si.quantity,
              balanceAfter: nextOnHand,
              unitCost: oi.unitCost,
              referenceType: "shipment",
              referenceId: shipment.parcelNumber,
              reason: `Dispatched ${shipment.parcelNumber} (${shipment.order.orderNumber})`,
              actorUserId: auth.userId,
            },
          });

          await tx.salesOrderItem.update({
            where: { id: oi.id },
            data: {
              reservedQuantity: Math.max(0, oi.reservedQuantity - consumeReserved),
              shippedQuantity: oi.shippedQuantity + si.quantity,
            },
          });
        } else {
          await tx.salesOrderItem.update({
            where: { id: oi.id },
            data: { shippedQuantity: oi.shippedQuantity + si.quantity },
          });
        }
      }

      const now = new Date();
      const existingLabel = (shipment.shippingLabelData ?? {}) as Record<string, unknown>;
      const updatedLabel = {
        ...existingLabel,
        courierName: courierName ?? existingLabel.courierName ?? null,
        trackingNumber: dto.trackingNumber,
      };

      const updated = await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: "SHIPPED",
          courierId,
          trackingNumber: dto.trackingNumber,
          estimatedDeliveryStart: dto.estimatedDeliveryStart ? new Date(dto.estimatedDeliveryStart) : null,
          estimatedDeliveryEnd: dto.estimatedDeliveryEnd ? new Date(dto.estimatedDeliveryEnd) : null,
          shippedAt: now,
          shippingLabelData: updatedLabel as Prisma.InputJsonValue,
        },
      });

      await tx.shipmentEvent.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          shipmentId: shipment.id,
          status: "SHIPPED",
          title: courierName ? `Handed over to ${courierName}` : "Parcel dispatched",
          description: dto.description?.trim() || `Tracking reference ${dto.trackingNumber} assigned.`,
          locationLabel: dto.locationLabel?.trim() || "Dispatch hub",
          occurredAt: now,
          actorUserId: auth.userId,
        },
      });

      const [orderItems, activeShipments] = await Promise.all([
        tx.salesOrderItem.findMany({
          where: { tenantId: auth.tenantId, orderId: shipment.orderId },
          select: { quantity: true, shippedQuantity: true },
        }),
        tx.shipment.findMany({
          where: { tenantId: auth.tenantId, orderId: shipment.orderId, status: { not: "CANCELLED" } },
          select: { status: true },
        }),
      ]);
      const nextFulfillment = deriveOrderFulfillmentStatus(orderItems, activeShipments);
      await tx.salesOrder.update({
        where: { id: shipment.orderId },
        data: { fulfillmentStatus: nextFulfillment },
      });

      // Automatically mint a public tracking token on first dispatch if none active
      let mintedToken: string | null = null;
      const existingToken = await tx.trackingToken.findFirst({
        where: { tenantId: auth.tenantId, orderId: shipment.orderId, revokedAt: null },
      });
      if (!existingToken) {
        mintedToken = randomBytes(32).toString("base64url");
        const tokenHash = createHash("sha256").update(mintedToken).digest("hex");
        await tx.trackingToken.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            orderId: shipment.orderId,
            tokenHash,
          },
        });
      }

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "delivery.shipment_dispatched",
        resourceType: "shipment",
        resourceId: shipment.id,
        requestId,
        metadata: {
          parcelNumber: shipment.parcelNumber,
          trackingNumber: dto.trackingNumber,
          courierName,
        },
      });

      return {
        id: updated.id,
        parcelNumber: updated.parcelNumber,
        trackingNumber: updated.trackingNumber,
        status: updated.status,
        shippedAt: updated.shippedAt,
        orderFulfillmentStatus: nextFulfillment,
        ...(mintedToken ? { trackingToken: mintedToken, publicTrackingPath: `/track/${mintedToken}` } : {}),
      };
    });
  }

  /* -------------------------------------- Append Validated Tracking Event */
  async appendShipmentEvent(auth: AuthContext, shipmentId: string, dto: AppendShipmentEventDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, tenantId: auth.tenantId },
      });
      if (!shipment) throw new NotFoundException("Parcel not found.");

      const allowed = ALLOWED_TRANSITIONS[shipment.status] ?? [];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(
          `Cannot transition parcel from ${shipment.status} to ${dto.status}.`,
        );
      }

      const occurredAt = dto.occurredAt ? new Date(dto.occurredAt) : new Date();
      const event = await tx.shipmentEvent.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          shipmentId: shipment.id,
          status: dto.status,
          title: dto.title,
          description: dto.description?.trim() || null,
          locationLabel: dto.locationLabel?.trim() || null,
          occurredAt,
          actorUserId: auth.userId,
        },
      });

      await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          status: dto.status,
          ...(dto.status === "DELIVERED" ? { deliveredAt: occurredAt } : {}),
        },
      });

      const [orderItems, activeShipments] = await Promise.all([
        tx.salesOrderItem.findMany({
          where: { tenantId: auth.tenantId, orderId: shipment.orderId },
          select: { quantity: true, shippedQuantity: true },
        }),
        tx.shipment.findMany({
          where: { tenantId: auth.tenantId, orderId: shipment.orderId, status: { not: "CANCELLED" } },
          select: { status: true },
        }),
      ]);
      const nextFulfillment = deriveOrderFulfillmentStatus(orderItems, activeShipments);
      const orderUpdate: Prisma.SalesOrderUpdateInput = { fulfillmentStatus: nextFulfillment };
      if (nextFulfillment === "DELIVERED") {
        orderUpdate.status = "COMPLETED";
      }

      await tx.salesOrder.update({
        where: { id: shipment.orderId },
        data: orderUpdate,
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "delivery.shipment_event_recorded",
        resourceType: "shipment_event",
        resourceId: event.id,
        requestId,
        metadata: { shipmentId: shipment.id, status: dto.status, title: dto.title },
      });

      return {
        eventId: event.id,
        shipmentId: shipment.id,
        status: dto.status,
        occurredAt: event.occurredAt,
        orderFulfillmentStatus: nextFulfillment,
      };
    });
  }

  /* --------------------------------------------------------- Shipping Label */
  async getShippingLabel(auth: AuthContext, shipmentId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, tenantId: auth.tenantId },
        include: {
          courier: { select: { name: true, phone: true } },
          order: {
            select: {
              orderNumber: true,
              invoiceNumber: true,
              customerName: true,
              customerPhone: true,
              shippingAddressSnapshot: true,
              currency: true,
              tenant: { select: { name: true, businessPhone: true, businessAddress: true } },
            },
          },
          items: {
            include: {
              orderItem: { select: { productName: true, variantName: true, sku: true } },
            },
          },
        },
      });
      if (!shipment) throw new NotFoundException("Parcel not found.");

      return {
        parcelNumber: shipment.parcelNumber,
        trackingNumber: shipment.trackingNumber,
        orderNumber: shipment.order.orderNumber,
        invoiceNumber: shipment.order.invoiceNumber,
        status: shipment.status,
        courierName: shipment.courier?.name ?? null,
        weightGrams: shipment.weightGrams,
        codAmount: Number(shipment.codAmount),
        currency: shipment.order.currency,
        sender: shipment.order.tenant,
        recipient: {
          name: shipment.order.customerName,
          phone: shipment.order.customerPhone,
          address: shipment.order.shippingAddressSnapshot,
        },
        items: shipment.items.map((i) => ({
          productName: i.orderItem.productName,
          variantName: i.orderItem.variantName,
          sku: i.orderItem.sku,
          quantity: i.quantity,
        })),
      };
    });
  }

  /* --------------------------------------------- Revocable Tracking Tokens */
  async issueTrackingToken(auth: AuthContext, orderId: string, rotate = false, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
        select: { id: true, orderNumber: true, customerPhone: true },
      });
      if (!order) throw new NotFoundException("Order not found.");

      if (rotate) {
        await tx.trackingToken.updateMany({
          where: { tenantId: auth.tenantId, orderId: order.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      const rawToken = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      const record = await tx.trackingToken.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          orderId: order.id,
          tokenHash,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: rotate ? "delivery.tracking_token_rotated" : "delivery.tracking_token_issued",
        resourceType: "tracking_token",
        resourceId: record.id,
        requestId,
        metadata: { orderId: order.id, orderNumber: order.orderNumber },
      });

      return {
        tokenId: record.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        trackingToken: rawToken,
        publicTrackingPath: `/track/${rawToken}`,
      };
    });
  }

  async revokeTrackingTokens(auth: AuthContext, orderId: string, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
        select: { id: true, orderNumber: true },
      });
      if (!order) throw new NotFoundException("Order not found.");

      const res = await tx.trackingToken.updateMany({
        where: { tenantId: auth.tenantId, orderId: order.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "delivery.tracking_tokens_revoked",
        resourceType: "sales_order",
        resourceId: order.id,
        requestId,
        metadata: { revokedCount: res.count },
      });

      return { orderId: order.id, revokedCount: res.count };
    });
  }

  /* ---------------------------- Public PII-Free Tracking & Narrow Media API */
  async lookupPublicTracking(rawToken: string) {
    const trimmed = rawToken.trim();
    if (trimmed.length < 16 || trimmed.length > 128) {
      throw new NotFoundException("Tracking record not found.");
    }
    const tokenHash = createHash("sha256").update(trimmed).digest("hex");
    const rows = await this.prisma.$queryRaw<Array<{ tracking: Record<string, unknown> | null }>>`
      SELECT public_lookup_tracking_by_token_hash(${tokenHash}) AS tracking
    `;
    const tracking = rows[0]?.tracking;
    if (!tracking) {
      throw new NotFoundException("Tracking link not found or no longer active.");
    }
    return tracking;
  }

  async getPublicTrackingImage(rawToken: string, imageId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const trimmed = rawToken.trim();
    if (trimmed.length < 16 || trimmed.length > 128) {
      throw new NotFoundException("Image not found.");
    }
    const tokenHash = createHash("sha256").update(trimmed).digest("hex");
    const rows = await this.prisma.$queryRaw<Array<{ storage_key: string; mime_type: string }>>`
      SELECT storage_key, mime_type
      FROM public_verify_tracking_image(${tokenHash}, ${imageId}::uuid)
    `;
    const row = rows[0];
    if (!row) {
      throw new NotFoundException("Image not found.");
    }
    const buffer = await this.storage.getObject(row.storage_key);
    if (!buffer) {
      throw new NotFoundException("Image file unavailable.");
    }
    return { buffer, mimeType: row.mime_type };
  }
}
