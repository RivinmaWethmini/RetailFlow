import {
  Body,
  Controller,
  Delete,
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
  CreateProductDto,
  CreateVariantInputDto,
  ImportProductsCsvDto,
  ListProductsQueryDto,
  UpdateProductDto,
  UpdateVariantDto,
} from "./dto/products.dto";
import { ProductsService } from "./products.service";

@ApiTags("Products")
@ApiBearerAuth()
@Controller({ path: "products", version: "1" })
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequirePermissions("catalog.read")
  list(@CurrentAuth() auth: AuthContext, @Query() query: ListProductsQueryDto) {
    return this.products.listProducts(auth, query);
  }

  @Get("lookup")
  @RequirePermissions("catalog.read")
  lookup(@CurrentAuth() auth: AuthContext, @Query("code") code: string) {
    return this.products.lookupByCode(auth, code ?? "");
  }

  @Get("export/csv")
  @RequirePermissions("catalog.read")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async exportCsv(@CurrentAuth() auth: AuthContext, @Res() res: Response) {
    const csv = await this.products.exportProductsCsv(auth);
    res.setHeader("Content-Disposition", `attachment; filename="velnora-products-${auth.tenantSlug}.csv"`);
    res.send(csv);
  }

  @Post("import/csv")
  @RequirePermissions("catalog.manage")
  importCsv(@CurrentAuth() auth: AuthContext, @Body() dto: ImportProductsCsvDto, @Req() req: AuthenticatedRequest) {
    return this.products.importProductsCsv(auth, dto, req.requestId);
  }

  @Get(":id")
  @RequirePermissions("catalog.read")
  getOne(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.products.getProduct(auth, id);
  }

  @Post()
  @RequirePermissions("catalog.manage")
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateProductDto, @Req() req: AuthenticatedRequest) {
    return this.products.createProduct(auth, dto, req.requestId);
  }

  @Patch(":id")
  @RequirePermissions("catalog.manage")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.products.updateProduct(auth, id, dto, req.requestId);
  }

  @Delete(":id")
  @RequirePermissions("catalog.manage")
  remove(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.products.deleteOrArchiveProduct(auth, id, req.requestId);
  }

  @Post(":id/variants")
  @RequirePermissions("catalog.manage")
  addVariant(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) productId: string,
    @Body() dto: CreateVariantInputDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.products.addVariant(auth, productId, dto, req.requestId);
  }

  @Patch(":id/variants/:variantId")
  @RequirePermissions("catalog.manage")
  updateVariant(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) productId: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateVariantDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.products.updateVariant(auth, productId, variantId, dto, req.requestId);
  }
}
