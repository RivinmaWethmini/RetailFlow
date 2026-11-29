import { Body, Controller, Get, Patch, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth } from "../auth/decorators/auth.decorators";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { UsersService } from "./users.service";

@ApiTags("Users & Profile")
@ApiBearerAuth()
@Controller({ path: "users", version: "1" })
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get("me")
  @ApiOperation({ summary: "Get authenticated user profile" })
  getMe(@CurrentAuth() auth: AuthContext) {
    return this.usersService.getProfile(auth);
  }

  @Patch("me")
  @ApiOperation({ summary: "Update permitted profile fields for the authenticated user" })
  updateMe(@CurrentAuth() auth: AuthContext, @Body() dto: UpdateProfileDto, @Req() req: AuthenticatedRequest) {
    return this.usersService.updateProfile(auth, dto, req.requestId);
  }
}
