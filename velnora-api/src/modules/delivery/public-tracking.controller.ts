import { Controller, Get, Header, Param, ParseUUIDPipe, Res } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { Public } from "../auth/decorators/auth.decorators";
import { DeliveryService } from "./delivery.service";

@ApiTags("Public Shipment Tracking")
@Controller({ path: "track", version: "1" })
export class PublicTrackingController {
  constructor(private readonly delivery: DeliveryService) {}

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Header("Cache-Control", "no-store")
  @Get(":token")
  lookup(@Param("token") token: string) {
    return this.delivery.lookupPublicTracking(token);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Get(":token/media/:imageId")
  async streamTrackingItemImage(
    @Param("token") token: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
    @Res() res: Response,
  ) {
    const { buffer, mimeType } = await this.delivery.getPublicTrackingImage(token, imageId);
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Content-Length", String(buffer.length));
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  }
}
