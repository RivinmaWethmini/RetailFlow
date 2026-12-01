import { Controller, Get, Header, Param } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Public } from "../auth/decorators/auth.decorators";
import { OrdersService } from "./orders.service";

@ApiTags("Public Digital Receipts")
@Controller({ path: "receipts/public", version: "1" })
export class PublicReceiptsController {
  constructor(private readonly orders: OrdersService) {}

  @Get(":token")
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header("Cache-Control", "no-store, no-cache, must-revalidate, private")
  getPublicReceipt(@Param("token") token: string) {
    return this.orders.lookupPublicReceipt(token);
  }
}
