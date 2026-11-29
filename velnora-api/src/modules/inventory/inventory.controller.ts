import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import {
  CreateLocationDto,
  CreateStockAdjustmentDto,
  CreateStockReceiptDto,
  ListBalancesQueryDto,
  ListMovementsQueryDto,
  UpdateLocationDto,
} from "./dto/inventory.dto";
import { InventoryService } from "./inventory.service";

@ApiTags("Inventory")
@ApiBearerAuth()
@Controller({ path: "inventory", version: "1" })
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get("summary")
  @RequirePermissions("inventory.read")
  summary(@CurrentAuth() auth: AuthContext) {
    return this.inventory.getWorkspaceSummary(auth);
  }

  @Get("locations")
  @RequirePermissions("inventory.read")
  listLocations(@CurrentAuth() auth: AuthContext) {
    return this.inventory.listLocations(auth);
  }

  @Post("locations")
  @RequirePermissions("inventory.manage")
  createLocation(@CurrentAuth() auth: AuthContext, @Body() dto: CreateLocationDto, @Req() req: AuthenticatedRequest) {
    return this.inventory.createLocation(auth, dto, req.requestId);
  }

  @Patch("locations/:id")
  @RequirePermissions("inventory.manage")
  updateLocation(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateLocationDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.inventory.updateLocation(auth, id, dto, req.requestId);
  }

  @Get("balances")
  @RequirePermissions("inventory.read")
  listBalances(@CurrentAuth() auth: AuthContext, @Query() query: ListBalancesQueryDto) {
    return this.inventory.listBalances(auth, query);
  }

  @Get("movements")
  @RequirePermissions("inventory.read")
  listMovements(@CurrentAuth() auth: AuthContext, @Query() query: ListMovementsQueryDto) {
    return this.inventory.listMovements(auth, query);
  }

  @Post("adjustments")
  @RequirePermissions("inventory.manage")
  recordAdjustment(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateStockAdjustmentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.inventory.recordAdjustment(auth, dto, req.requestId);
  }

  @Post("receipts")
  @RequirePermissions("inventory.manage")
  recordReceipt(@CurrentAuth() auth: AuthContext, @Body() dto: CreateStockReceiptDto, @Req() req: AuthenticatedRequest) {
    return this.inventory.recordReceipt(auth, dto, req.requestId);
  }

  @Get("alerts")
  @RequirePermissions("inventory.read")
  alerts(@CurrentAuth() auth: AuthContext) {
    return this.inventory.getLowStockAlerts(auth);
  }

  @Get("reorder-recommendations")
  @RequirePermissions("inventory.read")
  reorderRecommendations(@CurrentAuth() auth: AuthContext) {
    return this.inventory.getReorderRecommendations(auth);
  }

  @Get("export/csv")
  @RequirePermissions("inventory.read")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async exportCsv(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListBalancesQueryDto,
    @Res() res: Response,
  ) {
    const csv = await this.inventory.exportBalancesCsv(auth, query);
    res.setHeader("Content-Disposition", `attachment; filename="velnora-inventory-${auth.tenantSlug}.csv"`);
    res.send(csv);
  }
}
