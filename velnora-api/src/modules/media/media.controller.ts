import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";
import { Response } from "express";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import { MAX_IMAGE_BYTES } from "./image-security.util";
import { MediaService, type UploadedImageFile } from "./media.service";

class UpdateProductImageDto {
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  sortOrder?: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  altText?: string;

  @IsOptional()
  @IsUUID()
  variantId?: string | null;
}

@ApiTags("Product Media")
@ApiBearerAuth()
@Controller({ version: "1" })
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post("products/:productId/images")
  @RequirePermissions("catalog.manage")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  upload(
    @CurrentAuth() auth: AuthContext,
    @Param("productId", ParseUUIDPipe) productId: string,
    @UploadedFile() file: UploadedImageFile | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    const body = (req.body ?? {}) as Record<string, string | undefined>;
    return this.media.uploadProductImage(
      auth,
      productId,
      file,
      {
        variantId: body.variantId?.trim() || undefined,
        altText: body.altText?.trim() || undefined,
        isPrimary: body.isPrimary === "true",
      },
      req.requestId,
    );
  }

  @Patch("products/:productId/images/:imageId")
  @RequirePermissions("catalog.manage")
  update(
    @CurrentAuth() auth: AuthContext,
    @Param("productId", ParseUUIDPipe) productId: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @Body() dto: UpdateProductImageDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.media.updateProductImage(auth, productId, imageId, dto, req.requestId);
  }

  @Delete("products/:productId/images/:imageId")
  @RequirePermissions("catalog.manage")
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param("productId", ParseUUIDPipe) productId: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.media.deleteProductImage(auth, productId, imageId, req.requestId);
  }

  @Get("media/products/:imageId")
  @RequirePermissions("catalog.read")
  async stream(
    @CurrentAuth() auth: AuthContext,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    const { buffer, mimeType, etag } = await this.media.getAuthorizedImageBinary(auth, imageId);
    res.setHeader("ETag", etag);
    res.setHeader("Vary", "Authorization");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.setHeader("Content-Type", mimeType);
    res.send(buffer);
  }
}
