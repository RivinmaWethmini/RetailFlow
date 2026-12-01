import { Controller, Get, Param, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import type { AuthContext } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import { AnalyticsDateQueryDto, DeadStockQueryDto, FashionAnalyticsQueryDto } from "./dto/analytics.dto";
import { AnalyticsService } from "./analytics.service";

@ApiTags("Business Analytics & Reports")
@ApiBearerAuth()
@Controller({ path: "analytics", version: "1" })
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get("overview")
  @RequirePermissions("reports.read")
  overview(@CurrentAuth() auth: AuthContext, @Query() query: AnalyticsDateQueryDto) {
    return this.analytics.getExecutiveOverview(auth, query);
  }

  @Get("fashion")
  @RequirePermissions("reports.read")
  fashion(@CurrentAuth() auth: AuthContext, @Query() query: FashionAnalyticsQueryDto) {
    return this.analytics.getFashionIntelligence(auth, query);
  }

  @Get("dead-stock")
  @RequirePermissions("reports.read")
  deadStock(@CurrentAuth() auth: AuthContext, @Query() query: DeadStockQueryDto) {
    return this.analytics.getDeadStock(auth, query);
  }

  @Get("customer-delivery")
  @RequirePermissions("reports.read")
  customerDelivery(@CurrentAuth() auth: AuthContext, @Query() query: AnalyticsDateQueryDto) {
    return this.analytics.getCustomerDeliveryAnalytics(auth, query);
  }

  @Get("reports/:reportType")
  @RequirePermissions("reports.read")
  getReport(
    @CurrentAuth() auth: AuthContext,
    @Param("reportType") reportType: string,
    @Query() query: AnalyticsDateQueryDto,
  ) {
    return this.analytics.getFinancialReport(auth, reportType, query);
  }

  @Get("reports/:reportType/export.csv")
  @RequirePermissions("reports.read")
  async exportReportCsv(
    @CurrentAuth() auth: AuthContext,
    @Param("reportType") reportType: string,
    @Query() query: AnalyticsDateQueryDto,
    @Res() res: Response,
  ) {
    const { filename, csv } = await this.analytics.exportFinancialReportCsv(auth, reportType, query);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(csv);
  }
}

