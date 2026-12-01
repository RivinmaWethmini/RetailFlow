import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import { MAX_IMAGE_BYTES } from "../media/image-security.util";
import type { UploadedImageFile } from "../media/media.service";
import { CreateExpenseDto, ListExpensesQueryDto } from "./dto/finance.dto";
import { FinanceService } from "./finance.service";

@ApiTags("Finance & Expenses")
@ApiBearerAuth()
@Controller({ path: "finance", version: "1" })
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get("summary")
  @RequirePermissions("finance.read")
  summary(@CurrentAuth() auth: AuthContext) {
    return this.finance.getOperationalSummary(auth);
  }

  @Get("expenses")
  @RequirePermissions("finance.read")
  listExpenses(@CurrentAuth() auth: AuthContext, @Query() query: ListExpensesQueryDto) {
    return this.finance.listExpenses(auth, query);
  }

  @Post("expenses")
  @RequirePermissions("finance.manage")
  createExpense(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: CreateExpenseDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.finance.createExpense(auth, dto, req.requestId);
  }

  @Post("expenses/:id/receipt")
  @RequirePermissions("finance.manage")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  uploadReceipt(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.finance.uploadExpenseReceipt(auth, id, file);
  }

  @Get("expenses/:id/receipt")
  @RequirePermissions("finance.read")
  async getReceipt(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { buffer, mimeType } = await this.finance.streamExpenseReceipt(auth, id);
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Content-Length", String(buffer.length));
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }

  @Delete("expenses/:id")
  @RequirePermissions("finance.manage")
  deleteExpense(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.finance.deleteExpense(auth, id);
  }
}
