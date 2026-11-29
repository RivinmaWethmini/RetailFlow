import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CreateCategoryDto, UpdateCategoryDto } from "./dto/products.dto";
import { ProductsService } from "./products.service";

@ApiTags("Categories")
@ApiBearerAuth()
@Controller({ path: "categories", version: "1" })
export class CategoriesController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequirePermissions("catalog.read")
  list(@CurrentAuth() auth: AuthContext) {
    return this.products.listCategories(auth);
  }

  @Post()
  @RequirePermissions("catalog.manage")
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateCategoryDto, @Req() req: AuthenticatedRequest) {
    return this.products.createCategory(auth, dto, req.requestId);
  }

  @Patch(":id")
  @RequirePermissions("catalog.manage")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.products.updateCategory(auth, id, dto, req.requestId);
  }

  @Delete(":id")
  @RequirePermissions("catalog.manage")
  remove(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest) {
    return this.products.deleteCategory(auth, id, req.requestId);
  }
}
