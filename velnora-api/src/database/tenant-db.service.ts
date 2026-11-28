import { BadRequestException, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "./prisma.service";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Executes queries inside an explicit PostgreSQL transaction with transaction-local
 * tenant context (`set_config(..., true)` / `SET LOCAL`).
 *
 * Because `is_local = true`, PostgreSQL clears `app.current_tenant_id` automatically on
 * COMMIT or ROLLBACK, preventing tenant leakage across pooled connections.
 */
@Injectable()
export class TenantDbService {
  constructor(private readonly prisma: PrismaService) {}

  async runInTenantTransaction<T>(
    tenantId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!UUID_REGEX.test(tenantId)) {
      throw new BadRequestException("Invalid tenant identifier format");
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
      return fn(tx);
    });
  }
}
