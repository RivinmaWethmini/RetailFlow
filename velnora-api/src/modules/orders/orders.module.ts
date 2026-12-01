import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";
import { PublicReceiptsController } from "./public-receipts.controller";

@Module({
  imports: [AuthModule],
  controllers: [OrdersController, PublicReceiptsController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
