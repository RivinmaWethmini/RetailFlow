import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import {
  AppendShipmentEventDto,
  ConfirmPackedDto,
  CreateCourierDto,
  CreateShipmentDto,
  DispatchShipmentDto,
  IssueTrackingTokenDto,
  ListShipmentsQueryDto,
  UpdateCourierDto,
  VerifyScanDto,
} from "./dto/delivery.dto";
import { DeliveryService } from "./delivery.service";

@ApiTags("Delivery, Packing & Tracking")
@ApiBearerAuth()
@Controller({ path: "delivery", version: "1" })
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  @Get("couriers")
  @RequirePermissions("orders.read")
  listCouriers(@CurrentAuth() auth: AuthContext) {
    return this.delivery.listCouriers(auth);
  }

  @Post("couriers")
  @RequirePermissions("orders.manage")
  createCourier(@CurrentAuth() auth: AuthContext, @Body() dto: CreateCourierDto) {
    return this.delivery.createCourier(auth, dto);
  }

  @Patch("couriers/:id")
  @RequirePermissions("orders.manage")
  updateCourier(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCourierDto,
  ) {
    return this.delivery.updateCourier(auth, id, dto);
  }

  @Get("packing-queue")
  @RequirePermissions("orders.read")
  packingQueue(@CurrentAuth() auth: AuthContext) {
    return this.delivery.listPackingQueue(auth);
  }

  @Get("shipments")
  @RequirePermissions("orders.read")
  listShipments(@CurrentAuth() auth: AuthContext, @Query() query: ListShipmentsQueryDto) {
    return this.delivery.listShipments(auth, query);
  }

  @Post("orders/:orderId/shipments")
  @RequirePermissions("orders.manage")
  createShipment(
    @CurrentAuth() auth: AuthContext,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Body() dto: CreateShipmentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.delivery.createShipment(auth, orderId, dto, req.requestId);
  }

  @Post("shipments/:id/verify-scan")
  @RequirePermissions("orders.manage")
  verifyScan(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: VerifyScanDto,
  ) {
    return this.delivery.verifyScan(auth, id, dto);
  }

  @Post("shipments/:id/pack")
  @RequirePermissions("orders.manage")
  confirmPacked(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConfirmPackedDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.delivery.confirmPacked(auth, id, dto, req.requestId);
  }

  @Post("shipments/:id/dispatch")
  @RequirePermissions("orders.manage")
  dispatchShipment(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: DispatchShipmentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.delivery.dispatchShipment(auth, id, dto, req.requestId);
  }

  @Post("shipments/:id/events")
  @RequirePermissions("orders.manage")
  appendEvent(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AppendShipmentEventDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.delivery.appendShipmentEvent(auth, id, dto, req.requestId);
  }

  @Get("shipments/:id/label")
  @RequirePermissions("orders.read")
  getLabel(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.delivery.getShippingLabel(auth, id);
  }

  @Post("orders/:orderId/tracking-token")
  @RequirePermissions("orders.manage")
  issueTrackingToken(
    @CurrentAuth() auth: AuthContext,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Body() dto: IssueTrackingTokenDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.delivery.issueTrackingToken(auth, orderId, Boolean(dto.rotate), req.requestId);
  }

  @Delete("orders/:orderId/tracking-token")
  @RequirePermissions("orders.manage")
  revokeTrackingTokens(
    @CurrentAuth() auth: AuthContext,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.delivery.revokeTrackingTokens(auth, orderId, req.requestId);
  }
}
