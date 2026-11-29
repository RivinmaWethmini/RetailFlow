import { Controller, Get } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthContext } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";

/**
 * Narrowly scoped RBAC verification endpoint for Phase 3.2.
 * Complete financial ledger & expense APIs are scheduled for Phase 3.4.
 */
@ApiTags("Finance (RBAC Scoped)")
@ApiBearerAuth()
@Controller({ path: "finance", version: "1" })
export class FinanceController {
  @Get("summary")
  @RequirePermissions("finance.read")
  @ApiOperation({ summary: "Protected finance summary placeholder (verifies finance.read RBAC)" })
  getSummary(@CurrentAuth() auth: AuthContext) {
    return {
      tenantId: auth.tenantId,
      status: "not_implemented_yet",
      scheduledPhase: "Phase 3.4",
      revenue: 0,
      expenses: 0,
    };
  }
}
