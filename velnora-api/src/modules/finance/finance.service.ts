import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PaymentMethod, Prisma } from "@prisma/client";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import { validateAndSanitizeImage } from "../media/image-security.util";
import { LocalStorageAdapter } from "../media/storage.adapter";
import type { UploadedImageFile } from "../media/media.service";
import { CreateExpenseDto, ListExpensesQueryDto } from "./dto/finance.dto";

function toCents(val: number | Prisma.Decimal): number {
  return Math.round(Number(val) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

@Injectable()
export class FinanceService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
    private readonly storage: LocalStorageAdapter,
  ) {}

  async listExpenses(auth: AuthContext, query: ListExpensesQueryDto) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const search = query.search?.trim();
      const expenses = await tx.expense.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(query.category ? { category: query.category } : {}),
          ...(search
            ? {
                OR: [
                  { description: { contains: search, mode: "insensitive" } },
                  { vendorName: { contains: search, mode: "insensitive" } },
                  { category: { contains: search, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        include: { actor: { select: { fullName: true } } },
        orderBy: { expenseDate: "desc" },
        take: 150,
      });

      const byCategory = new Map<string, number>();
      let totalCents = 0;
      for (const e of expenses) {
        const c = toCents(e.amount);
        totalCents += c;
        byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + c);
      }

      return {
        totalAmount: fromCents(totalCents),
        categories: Array.from(byCategory.entries())
          .map(([category, cents]) => ({ category, total: fromCents(cents) }))
          .sort((a, b) => b.total - a.total),
        items: expenses.map((e) => ({
          id: e.id,
          category: e.category,
          description: e.description,
          amount: Number(e.amount),
          currency: e.currency,
          expenseDate: e.expenseDate,
          paymentMethod: e.paymentMethod,
          vendorName: e.vendorName,
          reference: e.reference,
          hasReceipt: Boolean(e.receiptStorageKey),
          receiptUrl: e.receiptStorageKey ? `/finance/expenses/${e.id}/receipt` : null,
          recordedBy: e.actor?.fullName ?? null,
          createdAt: e.createdAt,
        })),
      };
    });
  }

  async createExpense(auth: AuthContext, dto: CreateExpenseDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true } });
      const created = await tx.expense.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          category: dto.category,
          description: dto.description,
          amount: dto.amount,
          currency: tenant?.currency ?? "LKR",
          expenseDate: dto.expenseDate ? new Date(dto.expenseDate) : new Date(),
          paymentMethod: dto.paymentMethod ?? PaymentMethod.BANK_TRANSFER,
          vendorName: dto.vendorName?.trim() || null,
          reference: dto.reference?.trim() || null,
          actorUserId: auth.userId,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "finance.expense_created",
        resourceType: "expense",
        resourceId: created.id,
        requestId,
        metadata: { category: created.category, amount: Number(created.amount) },
      });

      return {
        id: created.id,
        category: created.category,
        description: created.description,
        amount: Number(created.amount),
        currency: created.currency,
        expenseDate: created.expenseDate,
      };
    });
  }

  async uploadExpenseReceipt(auth: AuthContext, expenseId: string, file: UploadedImageFile | undefined) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException("Please select a receipt image (JPG, PNG, or WebP).");
    }

    const sanitized = await validateAndSanitizeImage(file.buffer);
    const receiptId = randomUUID();
    const storageKey = `${auth.tenantId}/${receiptId}.${sanitized.extension}`;

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const expense = await tx.expense.findFirst({
        where: { id: expenseId, tenantId: auth.tenantId },
      });
      if (!expense) throw new NotFoundException("Expense record not found.");

      const previousKey = expense.receiptStorageKey;
      await this.storage.putObject(storageKey, sanitized.sanitizedBuffer);

      await tx.expense.update({
        where: { id: expense.id },
        data: {
          receiptStorageKey: storageKey,
          receiptMimeType: sanitized.mimeType,
          receiptSizeBytes: sanitized.sanitizedBuffer.length,
        },
      });

      if (previousKey) {
        await this.storage.deleteObject(previousKey);
      }

      return {
        expenseId: expense.id,
        receiptUrl: `/finance/expenses/${expense.id}/receipt`,
        mimeType: sanitized.mimeType,
        sizeBytes: sanitized.sanitizedBuffer.length,
      };
    });
  }

  async streamExpenseReceipt(auth: AuthContext, expenseId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const meta = await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      return tx.expense.findFirst({
        where: { id: expenseId, tenantId: auth.tenantId },
        select: { receiptStorageKey: true, receiptMimeType: true },
      });
    });
    if (!meta?.receiptStorageKey || !meta.receiptMimeType) {
      throw new NotFoundException("Expense receipt not found.");
    }
    const buffer = await this.storage.getObject(meta.receiptStorageKey);
    if (!buffer) throw new NotFoundException("Receipt file unavailable.");
    return { buffer, mimeType: meta.receiptMimeType };
  }

  async deleteExpense(auth: AuthContext, expenseId: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.expense.findFirst({ where: { id: expenseId, tenantId: auth.tenantId } });
      if (!existing) throw new NotFoundException("Expense record not found.");
      await tx.expense.delete({ where: { id: expenseId } });
      if (existing.receiptStorageKey) {
        await this.storage.deleteObject(existing.receiptStorageKey);
      }
      return { id: expenseId, deleted: true };
    });
  }

  async getOperationalSummary(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [tenant, orders, expensesSum, invoices, pendingCod] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true } }),
        tx.salesOrder.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" } },
          select: {
            grandTotal: true,
            refundedTotal: true,
            items: { select: { quantity: true, returnedQuantity: true, unitCost: true } },
          },
          take: 1000,
        }),
        tx.expense.aggregate({ where: { tenantId: auth.tenantId }, _sum: { amount: true } }),
        tx.supplierInvoice.findMany({
          where: { tenantId: auth.tenantId, status: { not: "PAID" } },
          select: { totalAmount: true, paidAmount: true },
        }),
        tx.shipment.aggregate({
          where: { tenantId: auth.tenantId, codSettlementStatus: "PENDING", status: { not: "CANCELLED" } },
          _sum: { codAmount: true },
        }),
      ]);

      let netSalesCents = 0;
      let netCogsCents = 0;
      for (const o of orders) {
        netSalesCents += Math.max(0, toCents(o.grandTotal) - toCents(o.refundedTotal));
        for (const item of o.items) {
          const netQty = Math.max(0, item.quantity - item.returnedQuantity);
          netCogsCents += toCents(item.unitCost) * netQty;
        }
      }

      const expensesCents = toCents(expensesSum._sum.amount ?? 0);
      const payablesCents = invoices.reduce(
        (sum, inv) => sum + Math.max(0, toCents(inv.totalAmount) - toCents(inv.paidAmount)),
        0,
      );
      const pendingCodCents = toCents(pendingCod._sum.codAmount ?? 0);

      return {
        currency: tenant?.currency ?? "LKR",
        netSales: fromCents(netSalesCents),
        estimatedCogs: fromCents(netCogsCents),
        operatingExpenses: fromCents(expensesCents),
        estimatedNetOperatingResult: fromCents(netSalesCents - netCogsCents - expensesCents),
        outstandingSupplierPayables: fromCents(payablesCents),
        pendingCodReceivables: fromCents(pendingCodCents),
        disclosure: "Operational estimate from recorded sales, expenses, and payables — not an audited accounting statement.",
      };
    });
  }
}
