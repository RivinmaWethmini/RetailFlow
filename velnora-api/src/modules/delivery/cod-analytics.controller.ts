import { Body, Controller, Get, Post, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import { CodAnalyticsService, CreateCodSettlementDto, ReconcileCodCsvDto } from "./cod-analytics.service";

@ApiTags("COD Settlements & Courier Analytics")
@ApiBearerAuth()
@Controller({ path: "delivery", version: "1" })
export class CodAnalyticsController {
  constructor(private readonly codAnalytics: CodAnalyticsService) {}

  @Get("cod/pending")
  @RequirePermissions("finance.read")
  listPendingCod(@CurrentAuth() auth: AuthContext) {
    return this.codAnalytics.listPendingCod(auth);
  }

  @Get("cod/settlements")
  @RequirePermissions("finance.read")
  listSettlements(@CurrentAuth() auth: AuthContext) {
    return this.codAnalytics.listCodSettlements(auth);
  }

  @Post("cod/settlements")
  @RequirePermissions("finance.manage")
  recordSettlement(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateCodSettlementDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.codAnalytics.recordCodSettlement(auth, dto, req.requestId);
  }

  @Post("cod/reconcile-csv")
  @RequirePermissions("finance.read")
  reconcileCsv(@CurrentAuth() auth: AuthContext, @Body() dto: ReconcileCodCsvDto) {
    return this.codAnalytics.previewCsvReconciliation(auth, dto);
  }

  @Get("analytics")
  @RequirePermissions("orders.read")
  analytics(@CurrentAuth() auth: AuthContext) {
    return this.codAnalytics.getDeliveryAnalytics(auth);
  }
}
