import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { redactMetadata } from "../../../common/logger/structured-logger.service";
import { TenantDbService } from "../../../database/tenant-db.service";

export interface AuditRecordInput {
  tenantId: string;
  actorUserId?: string | null;
  action: string;
  outcome?: "SUCCESS" | "FAILURE" | "DENIED";
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly tenantDb: TenantDbService) {}

  async recordInTx(tx: Prisma.TransactionClient, input: AuditRecordInput): Promise<void> {
    const sanitized = (redactMetadata(input.metadata ?? {}) ?? {}) as Prisma.InputJsonValue;
    await tx.auditLog.create({
      data: {
        id: randomUUID(),
        tenantId: input.tenantId,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        outcome: input.outcome ?? "SUCCESS",
        resourceType: input.resourceType,
        resourceId: input.resourceId ?? null,
        requestId: input.requestId ?? null,
        metadata: sanitized,
      },
    });
  }

  async record(input: AuditRecordInput): Promise<void> {
    await this.tenantDb.runInTenantTransaction(input.tenantId, async (tx) => {
      await this.recordInTx(tx, input);
    });
  }
}
