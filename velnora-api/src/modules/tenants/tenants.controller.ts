import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, Req } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { AuthContext, AuthenticatedRequest } from "../auth/auth.types";
import { CurrentAuth, RequirePermissions } from "../auth/decorators/auth.decorators";
import { UpdateMemberRoleDto, UpdateTenantSettingsDto } from "./dto/tenants.dto";
import { TenantsService } from "./tenants.service";

@ApiTags("Tenants, Settings & RBAC")
@ApiBearerAuth()
@Controller({ path: "tenants/current", version: "1" })
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Get()
  @RequirePermissions("business.read")
  @ApiOperation({ summary: "View current authenticated business details" })
  getCurrent(@CurrentAuth() auth: AuthContext) {
    return this.tenantsService.getCurrentTenant(auth);
  }

  @Patch()
  @RequirePermissions("settings.manage")
  @ApiOperation({ summary: "Update business settings (requires settings.manage permission)" })
  updateCurrent(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateTenantSettingsDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.tenantsService.updateCurrentTenant(auth, dto, req.requestId);
  }

  @Get("members")
  @RequirePermissions("users.read")
  @ApiOperation({ summary: "List members and roles in the active business" })
  listMembers(@CurrentAuth() auth: AuthContext) {
    return this.tenantsService.listMembersAndRoles(auth);
  }

  @Patch("members/:membershipId/role")
  @RequirePermissions("users.manage")
  @ApiOperation({ summary: "Change a member's role (enforces privilege-escalation and last-owner guards)" })
  updateMemberRole(
    @CurrentAuth() auth: AuthContext,
    @Param("membershipId", ParseUUIDPipe) membershipId: string,
    @Body() dto: UpdateMemberRoleDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.tenantsService.updateMemberRole(auth, membershipId, dto, req.requestId);
  }

  @Get("audit-logs")
  @RequirePermissions("audit.read")
  @ApiOperation({ summary: "View recent security audit logs for the active business" })
  listAuditLogs(@CurrentAuth() auth: AuthContext, @Query("limit") limit?: string) {
    return this.tenantsService.listAuditLogs(auth, limit ? parseInt(limit, 10) : 50);
  }
}
