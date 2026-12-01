import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import {
  CancelOrderDto,
  CreateOnlineOrderDto,
  CreateReturnDto,
  ListOrdersQueryDto,
  RecordOrderPaymentDto,
} from "./dto/orders.dto";
import { OrdersService } from "./orders.service";

@ApiTags("Orders, Invoices & Returns")
@ApiBearerAuth()
@Controller({ path: "orders", version: "1" })
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get("dashboard/summary")
  @RequirePermissions("business.read")
  dashboardSummary(@CurrentAuth() auth: AuthContext) {
    return this.orders.getDashboardSummary(auth);
  }

  @Get("payments/ledger")
  @RequirePermissions("orders.read")
  paymentsLedger(@CurrentAuth() auth: AuthContext) {
    return this.orders.listPayments(auth);
  }

  @Get()
  @RequirePermissions("orders.read")
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListOrdersQueryDto) {
    return this.orders.listOrders(auth, query);
  }

  @Post("online")
  @RequirePermissions("orders.manage")
  createOnlineOrder(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateOnlineOrderDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.orders.createOnlineOrder(auth, dto, req.requestId);
  }

  @Get(":id")
  @RequirePermissions("orders.read")
  getOne(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.orders.getOrderDetail(auth, id);
  }

  @Get(":id/invoice")
  @RequirePermissions("orders.read")
  getInvoice(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.orders.issueInvoiceReceiptLink(auth, id);
  }

  @Post(":id/confirm")
  @RequirePermissions("orders.manage")
  confirmOrder(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.orders.confirmOrder(auth, id, req.requestId);
  }

  @Post(":id/cancel")
  @RequirePermissions("orders.manage")
  cancelOrder(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.orders.cancelOrder(auth, id, dto, req.requestId);
  }

  @Post(":id/payments")
  @RequirePermissions("orders.manage")
  recordPayment(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RecordOrderPaymentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.orders.recordOrderPayment(auth, id, dto, req.requestId);
  }

  @Post(":id/returns")
  @RequirePermissions("refunds.approve")
  createReturn(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CreateReturnDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.orders.createReturn(auth, id, dto, req.requestId);
  }
}
