import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PaymentMethod, Prisma } from "@prisma/client";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";

function toCents(val: number | Prisma.Decimal): number {
  return Math.round(Number(val) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export class CodSettlementItemInputDto {
  @IsUUID()
  shipmentId!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  settledAmount!: number;
}

export class CreateCodSettlementDto {
  @IsString()
  @MinLength(8)
  @MaxLength(120)
  idempotencyKey!: string;

  @IsOptional()
  @IsUUID()
  courierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CodSettlementItemInputDto)
  items!: CodSettlementItemInputDto[];
}

export class ReconcileCodCsvDto {
  @IsString()
  @MinLength(3)
  @MaxLength(200000)
  csvText!: string;
}

@Injectable()
export class CodAnalyticsService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async listPendingCod(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const shipments = await tx.shipment.findMany({
        where: {
          tenantId: auth.tenantId,
          codAmount: { gt: 0 },
          codSettlementStatus: { in: ["PENDING", "DISCREPANCY"] },
          status: { notIn: ["CANCELLED", "RETURNED"] },
        },
        include: {
          courier: { select: { id: true, code: true, name: true } },
          order: { select: { id: true, orderNumber: true, customerName: true, currency: true } },
        },
        orderBy: [{ deliveredAt: "asc" }, { createdAt: "desc" }],
        take: 200,
      });

      const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
      const now = Date.now();

      const items = shipments.map((s) => {
        const isDelivered = s.status === "DELIVERED";
        const overdueSettlement = Boolean(
          isDelivered && s.deliveredAt && now - s.deliveredAt.getTime() > threeDaysMs,
        );
        return {
          shipmentId: s.id,
          parcelNumber: s.parcelNumber,
          trackingNumber: s.trackingNumber,
          orderId: s.orderId,
          orderNumber: s.order.orderNumber,
          customerName: s.order.customerName,
          currency: s.order.currency,
          courier: s.courier,
          shipmentStatus: s.status,
          codAmount: Number(s.codAmount),
          codSettlementStatus: s.codSettlementStatus,
          deliveredAt: s.deliveredAt,
          isDeliveredAwaitingSettlement: isDelivered,
          isMissingSettlementAlert: overdueSettlement,
        };
      });

      const deliveredPendingCents = items
        .filter((i) => i.isDeliveredAwaitingSettlement)
        .reduce((sum, i) => sum + toCents(i.codAmount), 0);
      const inTransitCodCents = items
        .filter((i) => !i.isDeliveredAwaitingSettlement)
        .reduce((sum, i) => sum + toCents(i.codAmount), 0);

      return {
        deliveredAwaitingSettlementTotal: fromCents(deliveredPendingCents),
        inTransitCodTotal: fromCents(inTransitCodCents),
        missingSettlementCount: items.filter((i) => i.isMissingSettlementAlert).length,
        items,
      };
    });
  }

  async listCodSettlements(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const rows = await tx.codSettlement.findMany({
        where: { tenantId: auth.tenantId },
        include: {
          courier: { select: { id: true, code: true, name: true } },
          recordedBy: { select: { fullName: true } },
          _count: { select: { items: true } },
        },
        orderBy: { settledAt: "desc" },
        take: 100,
      });

      return rows.map((r) => ({
        id: r.id,
        settlementNumber: r.settlementNumber,
        courier: r.courier,
        expectedTotal: Number(r.expectedTotal),
        settledTotal: Number(r.settledTotal),
        discrepancyTotal: Number(r.discrepancyTotal),
        reference: r.reference,
        notes: r.notes,
        parcelCount: r._count.items,
        recordedBy: r.recordedBy?.fullName ?? null,
        settledAt: r.settledAt,
      }));
    });
  }

  async recordCodSettlement(auth: AuthContext, dto: CreateCodSettlementDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.codSettlement.findUnique({
        where: { tenantId_idempotencyKey: { tenantId: auth.tenantId, idempotencyKey: dto.idempotencyKey } },
      });
      if (existing) {
        return {
          settlementId: existing.id,
          settlementNumber: existing.settlementNumber,
          settledTotal: Number(existing.settledTotal),
          discrepancyTotal: Number(existing.discrepancyTotal),
          idempotentReplay: true,
        };
      }

      const shipmentIds = Array.from(new Set(dto.items.map((i) => i.shipmentId)));
      const shipments = await tx.shipment.findMany({
        where: { tenantId: auth.tenantId, id: { in: shipmentIds } },
        include: { order: true },
      });
      const shipMap = new Map(shipments.map((s) => [s.id, s]));
      if (shipments.length !== shipmentIds.length) {
        throw new NotFoundException("One or more shipments were not found.");
      }

      let expectedTotalCents = 0;
      let settledTotalCents = 0;
      const plan = dto.items.map((reqItem) => {
        const s = shipMap.get(reqItem.shipmentId)!;
        if (s.codSettlementStatus === "SETTLED") {
          throw new BadRequestException(`Parcel ${s.parcelNumber} has already been settled.`);
        }
        const expectedCents = toCents(s.codAmount);
        const settledCents = toCents(reqItem.settledAmount);
        const discrepancyCents = expectedCents - settledCents;
        expectedTotalCents += expectedCents;
        settledTotalCents += settledCents;
        return { shipment: s, expectedCents, settledCents, discrepancyCents };
      });

      const discrepancyTotalCents = expectedTotalCents - settledTotalCents;
      const settlementNumber = `COD-${Date.now().toString().slice(-6)}`;

      const settlement = await tx.codSettlement.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          courierId: dto.courierId ?? plan[0]?.shipment.courierId ?? null,
          settlementNumber,
          idempotencyKey: dto.idempotencyKey,
          expectedTotal: fromCents(expectedTotalCents),
          settledTotal: fromCents(settledTotalCents),
          discrepancyTotal: fromCents(discrepancyTotalCents),
          reference: dto.reference?.trim() || null,
          notes: dto.notes?.trim() || null,
          recordedByUserId: auth.userId,
        },
      });

      for (const line of plan) {
        await tx.codSettlementItem.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            settlementId: settlement.id,
            shipmentId: line.shipment.id,
            expectedAmount: fromCents(line.expectedCents),
            settledAmount: fromCents(line.settledCents),
            discrepancyAmount: fromCents(line.discrepancyCents),
          },
        });

        const nextCodStatus = line.discrepancyCents === 0 ? "SETTLED" : "DISCREPANCY";
        await tx.shipment.update({
          where: { id: line.shipment.id },
          data: { codSettlementStatus: nextCodStatus },
        });

        // Credit settled COD payment to the parent SalesOrder if balance remains
        const order = line.shipment.order;
        const remainingCents = Math.max(0, toCents(order.grandTotal) - toCents(order.amountPaid));
        const creditCents = Math.min(remainingCents, line.settledCents);
        if (creditCents > 0) {
          await tx.payment.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              orderId: order.id,
              method: PaymentMethod.CASH_ON_DELIVERY,
              amount: fromCents(creditCents),
              tenderedAmount: fromCents(creditCents),
              changeAmount: 0,
              externalReference: `${settlementNumber}${dto.reference ? ` · ${dto.reference}` : ""}`,
              recordedByUserId: auth.userId,
            },
          });
          const nextPaidCents = toCents(order.amountPaid) + creditCents;
          await tx.salesOrder.update({
            where: { id: order.id },
            data: {
              amountPaid: fromCents(nextPaidCents),
              paymentStatus: nextPaidCents >= toCents(order.grandTotal) ? "PAID" : "PARTIALLY_PAID",
              codCollected: true,
            },
          });
        }
      }

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "delivery.cod_settlement_recorded",
        resourceType: "cod_settlement",
        resourceId: settlement.id,
        requestId,
        metadata: {
          settlementNumber,
          parcelCount: plan.length,
          expectedTotal: fromCents(expectedTotalCents),
          settledTotal: fromCents(settledTotalCents),
          discrepancyTotal: fromCents(discrepancyTotalCents),
        },
      });

      return {
        settlementId: settlement.id,
        settlementNumber: settlement.settlementNumber,
        expectedTotal: fromCents(expectedTotalCents),
        settledTotal: fromCents(settledTotalCents),
        discrepancyTotal: fromCents(discrepancyTotalCents),
        idempotentReplay: false,
      };
    });
  }

  /* ------------------------------------ CSV Courier COD Reconciliation */
  async previewCsvReconciliation(auth: AuthContext, dto: ReconcileCodCsvDto) {
    const rawLines = dto.csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) {
      throw new BadRequestException("CSV content is empty.");
    }

    const parsedRows: Array<{ trackingNumber: string; settledAmount: number }> = [];
    for (let idx = 0; idx < rawLines.length; idx++) {
      const cols = rawLines[idx]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
      if (idx === 0 && cols[0]?.toLowerCase().includes("tracking")) continue; // header row
      const trk = cols[0];
      const amt = Number(cols[1]);
      if (!trk || Number.isNaN(amt) || amt < 0) continue;
      parsedRows.push({ trackingNumber: trk, settledAmount: Number(amt.toFixed(2)) });
    }

    if (parsedRows.length === 0) {
      throw new BadRequestException(
        "No valid rows found. Format each row as: trackingNumber,settledAmount",
      );
    }

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const pendingShipments = await tx.shipment.findMany({
        where: {
          tenantId: auth.tenantId,
          codAmount: { gt: 0 },
          codSettlementStatus: { in: ["PENDING", "DISCREPANCY"] },
          status: { notIn: ["CANCELLED", "RETURNED"] },
        },
        include: {
          courier: { select: { name: true } },
          order: { select: { orderNumber: true } },
        },
      });

      const byTracking = new Map(
        pendingShipments
          .filter((s) => s.trackingNumber)
          .map((s) => [s.trackingNumber!.toUpperCase(), s]),
      );

      const matchedIds = new Set<string>();
      const matched: Array<{
        shipmentId: string;
        parcelNumber: string;
        trackingNumber: string;
        orderNumber: string;
        expectedAmount: number;
        settledAmount: number;
        discrepancy: number;
      }> = [];
      const discrepancies: typeof matched = [];
      const unknownTrackingNumbers: Array<{ trackingNumber: string; settledAmount: number }> = [];

      for (const row of parsedRows) {
        const ship = byTracking.get(row.trackingNumber.toUpperCase());
        if (!ship) {
          unknownTrackingNumbers.push(row);
          continue;
        }
        matchedIds.add(ship.id);
        const expected = Number(ship.codAmount);
        const disc = Number((expected - row.settledAmount).toFixed(2));
        const item = {
          shipmentId: ship.id,
          parcelNumber: ship.parcelNumber,
          trackingNumber: ship.trackingNumber!,
          orderNumber: ship.order.orderNumber,
          expectedAmount: expected,
          settledAmount: row.settledAmount,
          discrepancy: disc,
        };
        if (Math.abs(disc) < 0.01) matched.push(item);
        else discrepancies.push(item);
      }

      const missingFromCsv = pendingShipments
        .filter((s) => s.status === "DELIVERED" && !matchedIds.has(s.id))
        .map((s) => ({
          shipmentId: s.id,
          parcelNumber: s.parcelNumber,
          trackingNumber: s.trackingNumber,
          orderNumber: s.order.orderNumber,
          courierName: s.courier?.name ?? null,
          expectedAmount: Number(s.codAmount),
          deliveredAt: s.deliveredAt,
        }));

      return {
        parsedRowCount: parsedRows.length,
        matched,
        discrepancies,
        missingFromCsv,
        unknownTrackingNumbers,
      };
    });
  }

  /* ----------------------- Delivery Delay Alerts & Courier Performance */
  async getDeliveryAnalytics(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [couriers, shipments] = await Promise.all([
        tx.courier.findMany({ where: { tenantId: auth.tenantId }, orderBy: { name: "asc" } }),
        tx.shipment.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" } },
          include: {
            courier: { select: { id: true, name: true } },
            order: { select: { orderNumber: true, customerName: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 500,
        }),
      ]);

      const now = Date.now();
      const delayedShipments = shipments
        .filter(
          (s) =>
            ["SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(s.status) &&
            s.estimatedDeliveryEnd &&
            s.estimatedDeliveryEnd.getTime() < now,
        )
        .map((s) => ({
          shipmentId: s.id,
          parcelNumber: s.parcelNumber,
          trackingNumber: s.trackingNumber,
          orderNumber: s.order.orderNumber,
          customerName: s.order.customerName,
          courierName: s.courier?.name ?? "Unassigned",
          status: s.status,
          estimatedDeliveryEnd: s.estimatedDeliveryEnd,
          hoursOverdue: Math.max(1, Math.round((now - s.estimatedDeliveryEnd!.getTime()) / 3600000)),
        }));

      const courierStats = couriers.map((c) => {
        const list = shipments.filter((s) => s.courierId === c.id);
        const total = list.length;
        const delivered = list.filter((s) => s.status === "DELIVERED");
        const failed = list.filter((s) => s.status === "FAILED_DELIVERY" || s.status === "RETURNED");
        const onTime = delivered.filter(
          (s) => !s.estimatedDeliveryEnd || (s.deliveredAt && s.deliveredAt.getTime() <= s.estimatedDeliveryEnd.getTime()),
        );
        const transitHoursList = delivered
          .filter((s) => s.shippedAt && s.deliveredAt)
          .map((s) => (s.deliveredAt!.getTime() - s.shippedAt!.getTime()) / 3600000);
        const avgTransitHours =
          transitHoursList.length > 0
            ? Number((transitHoursList.reduce((a, b) => a + b, 0) / transitHoursList.length).toFixed(1))
            : null;
        const pendingCod = list
          .filter((s) => s.codSettlementStatus === "PENDING" || s.codSettlementStatus === "DISCREPANCY")
          .reduce((sum, s) => sum + Number(s.codAmount), 0);

        return {
          courierId: c.id,
          code: c.code,
          name: c.name,
          totalParcels: total,
          deliveredCount: delivered.length,
          failedOrReturnedCount: failed.length,
          onTimeRatePct: delivered.length > 0 ? Math.round((onTime.length / delivered.length) * 100) : null,
          failureRatePct: total > 0 ? Math.round((failed.length / total) * 100) : 0,
          avgTransitHours,
          pendingCodAmount: Number(pendingCod.toFixed(2)),
        };
      });

      return {
        delayedCount: delayedShipments.length,
        delayedShipments,
        courierPerformance: courierStats,
      };
    });
  }
}
