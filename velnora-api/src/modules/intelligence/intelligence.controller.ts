import { Body, Controller, Get, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import {
  BusinessAssistantChatDto,
  CreateDraftPoFromReorderDto,
  HealthScoreQueryDto,
  ReorderAssistantQueryDto,
  WhatIfSimulationDto,
} from "./dto/intelligence.dto";
import { IntelligenceService } from "./intelligence.service";

@ApiTags("Velnora Decision Intelligence")
@ApiBearerAuth()
@Controller({ path: "intelligence", version: "1" })
export class IntelligenceController {
  constructor(private readonly intelligence: IntelligenceService) {}

  @Get("profit-leaks")
  @RequirePermissions("reports.profit")
  profitLeaks(
    @CurrentAuth() auth: AuthContext,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
  ) {
    return this.intelligence.detectProfitLeaks(auth, dateFrom, dateTo);
  }

  @Get("health-score")
  @RequirePermissions("reports.read")
  healthScore(@CurrentAuth() auth: AuthContext, @Query() query: HealthScoreQueryDto) {
    return this.intelligence.getBusinessHealthScore(auth, query);
  }

  @Post("what-if")
  @RequirePermissions("reports.profit")
  whatIf(@CurrentAuth() auth: AuthContext, @Body() dto: WhatIfSimulationDto) {
    return this.intelligence.simulateWhatIf(auth, dto);
  }

  @Get("reorder-assistant")
  @RequirePermissions("inventory.read")
  reorderAssistant(@CurrentAuth() auth: AuthContext, @Query() query: ReorderAssistantQueryDto) {
    return this.intelligence.getReorderRecommendations(auth, query);
  }

  @Post("reorder-assistant/create-draft-po")
  @RequirePermissions("inventory.manage")
  createDraftPo(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateDraftPoFromReorderDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.intelligence.createDraftPoFromRecommendations(auth, dto, req.requestId);
  }

  @Post("chat")
  chat(@CurrentAuth() auth: AuthContext, @Body() dto: BusinessAssistantChatDto) {
    return this.intelligence.askBusinessAssistant(auth, dto);
  }
}
