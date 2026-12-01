import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import {
  CashMovementDto,
  CheckoutDto,
  CloseShiftDto,
  OpenShiftDto,
  SuspendCartDto,
} from "./dto/pos.dto";
import { PosService } from "./pos.service";

@ApiTags("Point of Sale & Shifts")
@ApiBearerAuth()
@Controller({ path: "pos", version: "1" })
export class PosController {
  constructor(private readonly pos: PosService) {}

  @Post("checkout")
  @RequirePermissions("pos.checkout")
  checkout(@CurrentAuth() auth: AuthContext, @Body() dto: CheckoutDto, @Req() req: AuthenticatedRequest) {
    return this.pos.checkout(auth, dto, req.requestId);
  }

  @Get("registers")
  @RequirePermissions("pos.checkout")
  listRegisters(@CurrentAuth() auth: AuthContext) {
    return this.pos.listRegisters(auth);
  }

  @Get("shifts/active")
  @RequirePermissions("pos.checkout")
  activeShift(@CurrentAuth() auth: AuthContext) {
    return this.pos.getActiveShift(auth);
  }

  @Get("shifts")
  @RequirePermissions("pos.checkout")
  listShifts(@CurrentAuth() auth: AuthContext) {
    return this.pos.listShifts(auth);
  }

  @Post("shifts/open")
  @RequirePermissions("pos.checkout")
  openShift(@CurrentAuth() auth: AuthContext, @Body() dto: OpenShiftDto, @Req() req: AuthenticatedRequest) {
    return this.pos.openShift(auth, dto, req.requestId);
  }

  @Post("shifts/:id/cash-movements")
  @RequirePermissions("pos.checkout")
  cashMovement(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CashMovementDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pos.recordCashMovement(auth, id, dto, req.requestId);
  }

  @Post("shifts/:id/close")
  @RequirePermissions("pos.checkout")
  closeShift(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CloseShiftDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pos.closeShift(auth, id, dto, req.requestId);
  }

  @Get("suspended-carts")
  @RequirePermissions("pos.checkout")
  listSuspended(@CurrentAuth() auth: AuthContext) {
    return this.pos.listSuspendedCarts(auth);
  }

  @Post("suspended-carts")
  @RequirePermissions("pos.checkout")
  suspend(@CurrentAuth() auth: AuthContext, @Body() dto: SuspendCartDto) {
    return this.pos.suspendCart(auth, dto);
  }

  @Post("suspended-carts/:id/resume")
  @RequirePermissions("pos.checkout")
  resume(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.pos.resumeSuspendedCart(auth, id);
  }

  @Delete("suspended-carts/:id")
  @RequirePermissions("pos.checkout")
  removeSuspended(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.pos.deleteSuspendedCart(auth, id);
  }
}
