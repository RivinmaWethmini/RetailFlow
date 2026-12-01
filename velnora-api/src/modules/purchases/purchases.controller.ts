import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import {
  CreatePurchaseOrderDto,
  CreateSupplierInvoiceDto,
  ListPurchaseOrdersQueryDto,
  ReceiveGoodsDto,
  RecordSupplierPaymentDto,
  UpsertSupplierVariantCostDto,
} from "./dto/purchases.dto";
import { PurchasesService } from "./purchases.service";

@ApiTags("Purchases, GRNs & Supplier Ledger")
@ApiBearerAuth()
@Controller({ path: "purchases", version: "1" })
export class PurchasesController {
  constructor(private readonly purchases: PurchasesService) {}

  @Get("orders")
  @RequirePermissions("reports.profit")
  listOrders(@CurrentAuth() auth: AuthContext, @Query() query: ListPurchaseOrdersQueryDto) {
    return this.purchases.listPurchaseOrders(auth, query);
  }

  @Post("orders")
  @RequirePermissions("inventory.manage")
  createOrder(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreatePurchaseOrderDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.purchases.createPurchaseOrder(auth, dto, req.requestId);
  }

  @Post("orders/:id/approve")
  @RequirePermissions("reports.profit")
  approveOrder(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.purchases.approvePurchaseOrder(auth, id, req.requestId);
  }

  @Post("orders/:id/cancel")
  @RequirePermissions("reports.profit")
  cancelOrder(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.purchases.cancelPurchaseOrder(auth, id);
  }

  @Post("orders/:id/receive")
  @RequirePermissions("inventory.manage")
  receiveGoods(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ReceiveGoodsDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.purchases.receiveGoods(auth, id, dto, req.requestId);
  }

  @Get("invoices")
  @RequirePermissions("finance.read")
  listInvoices(@CurrentAuth() auth: AuthContext) {
    return this.purchases.listSupplierInvoices(auth);
  }

  @Post("invoices")
  @RequirePermissions("finance.manage")
  createInvoice(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateSupplierInvoiceDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.purchases.createSupplierInvoice(auth, dto, req.requestId);
  }

  @Post("payments")
  @RequirePermissions("finance.manage")
  recordPayment(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: RecordSupplierPaymentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.purchases.recordSupplierPayment(auth, dto, req.requestId);
  }

  @Get("suppliers/balances")
  @RequirePermissions("finance.read")
  supplierBalances(@CurrentAuth() auth: AuthContext) {
    return this.purchases.getSupplierBalances(auth);
  }

  @Get("supplier-costs")
  @RequirePermissions("reports.profit")
  listSupplierCosts(@CurrentAuth() auth: AuthContext) {
    return this.purchases.listSupplierVariantCosts(auth);
  }

  @Post("supplier-costs")
  @RequirePermissions("reports.profit")
  upsertSupplierCost(@CurrentAuth() auth: AuthContext, @Body() dto: UpsertSupplierVariantCostDto) {
    return this.purchases.upsertSupplierVariantCost(auth, dto);
  }
}
