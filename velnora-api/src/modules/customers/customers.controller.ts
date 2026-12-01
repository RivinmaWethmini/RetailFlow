import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import {
  CheckDuplicateCustomerQueryDto,
  CreateCustomerDto,
  CustomerAddressInputDto,
  ListCustomersQueryDto,
  RecordCustomerCreditDto,
  RecordLoyaltyEntryDto,
  UpdateCustomerAddressDto,
  UpdateCustomerDto,
} from "./dto/customers.dto";
import { CustomersService } from "./customers.service";

@ApiTags("Customer CRM")
@ApiBearerAuth()
@Controller({ path: "customers", version: "1" })
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get("check-duplicate")
  @RequirePermissions("customers.read")
  checkDuplicate(@CurrentAuth() auth: AuthContext, @Query() query: CheckDuplicateCustomerQueryDto) {
    return this.customers.checkDuplicate(auth, query);
  }

  @Get()
  @RequirePermissions("customers.read")
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListCustomersQueryDto) {
    return this.customers.listCustomers(auth, query);
  }

  @Post()
  @RequirePermissions("customers.manage")
  create(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateCustomerDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.customers.createCustomer(auth, dto, req.requestId);
  }

  @Get(":id")
  @RequirePermissions("customers.read")
  getOne(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.customers.getCustomerDetail(auth, id);
  }

  @Patch(":id")
  @RequirePermissions("customers.manage")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.customers.updateCustomer(auth, id, dto, req.requestId);
  }

  @Post(":id/addresses")
  @RequirePermissions("customers.manage")
  addAddress(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CustomerAddressInputDto,
  ) {
    return this.customers.addAddress(auth, id, dto);
  }

  @Patch(":id/addresses/:addressId")
  @RequirePermissions("customers.manage")
  updateAddress(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("addressId", ParseUUIDPipe) addressId: string,
    @Body() dto: UpdateCustomerAddressDto,
  ) {
    return this.customers.updateAddress(auth, id, addressId, dto);
  }

  @Delete(":id/addresses/:addressId")
  @RequirePermissions("customers.manage")
  deleteAddress(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("addressId", ParseUUIDPipe) addressId: string,
  ) {
    return this.customers.deleteAddress(auth, id, addressId);
  }

  @Get(":id/credit")
  @RequirePermissions("customers.read")
  listCredit(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.customers.listCreditEntries(auth, id);
  }

  @Post(":id/credit")
  @RequirePermissions("customers.manage")
  recordCredit(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RecordCustomerCreditDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.customers.recordCreditEntry(auth, id, dto, req.requestId);
  }

  @Get(":id/loyalty")
  @RequirePermissions("customers.read")
  listLoyalty(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.customers.listLoyaltyEntries(auth, id);
  }

  @Post(":id/loyalty")
  @RequirePermissions("customers.manage")
  recordLoyalty(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RecordLoyaltyEntryDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.customers.recordLoyaltyEntry(auth, id, dto, req.requestId);
  }
}
