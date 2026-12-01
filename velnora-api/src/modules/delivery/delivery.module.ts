import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MediaModule } from "../media/media.module";
import { CodAnalyticsController } from "./cod-analytics.controller";
import { CodAnalyticsService } from "./cod-analytics.service";
import { DeliveryController } from "./delivery.controller";
import { DeliveryService } from "./delivery.service";
import { PublicTrackingController } from "./public-tracking.controller";

@Module({
  imports: [AuthModule, MediaModule],
  controllers: [DeliveryController, CodAnalyticsController, PublicTrackingController],
  providers: [DeliveryService, CodAnalyticsService],
  exports: [DeliveryService, CodAnalyticsService],
})
export class DeliveryModule {}
