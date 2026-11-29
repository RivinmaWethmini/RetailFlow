import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CreateSupplierDto, ListSuppliersQueryDto, UpdateSupplierDto } from "./dto/suppliers.dto";
import { SuppliersService } from "./suppliers.service";

@ApiTags("Suppliers")
@ApiBearerAuth()
@Controller({ path: "suppliers", version: "1" })
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  @RequirePermissions("catalog.read")
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListSuppliersQueryDto) {
    return this.suppliers.list(auth, query);
  }

  @Get(":id")
  @RequirePermissions("catalog.read")
  getOne(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.suppliers.getById(auth, id);
  }

  @Post()
  @RequirePermissions("catalog.manage")
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateSupplierDto, @Req() req: AuthenticatedRequest) {
    return this.suppliers.create(auth, dto, req.requestId);
  }

  @Patch(":id")
  @RequirePermissions("catalog.manage")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.suppliers.update(auth, id, dto, req.requestId);
  }

  @Delete(":id")
  @RequirePermissions("catalog.manage")
  remove(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.suppliers.deactivateOrDelete(auth, id, req.requestId);
  }
}
