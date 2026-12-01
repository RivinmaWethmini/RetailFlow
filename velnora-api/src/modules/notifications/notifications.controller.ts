import { Controller, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { AuthContext } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import { NotificationsService } from "./notifications.service";

@ApiTags("Business Notifications")
@ApiBearerAuth()
@Controller({ path: "notifications", version: "1" })
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequirePermissions("business.read")
  list(@CurrentAuth() auth: AuthContext) {
    return this.notifications.listAndSyncNotifications(auth);
  }

  @Post("read-all")
  @RequirePermissions("business.read")
  markAllRead(@CurrentAuth() auth: AuthContext) {
    return this.notifications.markAllRead(auth);
  }

  @Post(":id/read")
  @RequirePermissions("business.read")
  markRead(@CurrentAuth() auth: AuthContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.notifications.markRead(auth, id);
  }
}
