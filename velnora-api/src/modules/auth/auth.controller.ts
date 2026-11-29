import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import type { AuthContext, AuthenticatedRequest } from "./auth.types";
import { CurrentAuth, Public } from "./decorators/auth.decorators";
import { ChangePasswordDto, LoginDto, RegisterDto, SwitchTenantDto } from "./dto/auth.dto";
import { CsrfGuard } from "./guards/csrf.guard";
import { AuthService, type AuthSessionResult, type SessionMetadata } from "./services/auth.service";
import { REFRESH_COOKIE_NAME, TokenService } from "./services/token.service";

function extractMeta(req: AuthenticatedRequest): SessionMetadata {
  return {
    userAgent: req.header("user-agent") ?? undefined,
    ipAddress: req.ip ?? req.socket?.remoteAddress ?? undefined,
    requestId: req.requestId,
  };
}

function toSafeAuthPayload(res: Response, tokens: TokenService, result: AuthSessionResult) {
  const csrfToken = tokens.setAuthCookies(res, result.rawRefreshToken);
  return {
    accessToken: result.accessToken,
    expiresInSeconds: result.expiresInSeconds,
    csrfToken,
    user: result.user,
    activeTenant: result.activeTenant,
    role: result.role,
    permissions: result.permissions,
    memberships: result.memberships,
    sessionId: result.sessionId,
  };
}

@ApiTags("Authentication & Sessions")
@Controller({ path: "auth", version: "1" })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokens: TokenService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post("register")
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: "Register a new business and owner account atomically" })
  @ApiResponse({ status: 201, description: "Business and owner registered; session cookies issued" })
  @ApiResponse({ status: 409, description: "Account already exists" })
  async register(
    @Body() dto: RegisterDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(dto, extractMeta(req));
    return toSafeAuthPayload(res, this.tokens, result);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Authenticate with email and password" })
  @ApiResponse({ status: 200, description: "Authenticated; access token returned and refresh cookie set" })
  @ApiResponse({ status: 401, description: "Invalid credentials" })
  async login(
    @Body() dto: LoginDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto, extractMeta(req));
    return toSafeAuthPayload(res, this.tokens, result);
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Rotate HttpOnly refresh token and issue a fresh 15-minute JWT" })
  @ApiResponse({ status: 200, description: "Session rotated" })
  @ApiResponse({ status: 401, description: "Missing, expired, or reused refresh token" })
  @ApiResponse({ status: 409, description: "Concurrent refresh already in progress" })
  async refresh(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[REFRESH_COOKIE_NAME];
    try {
      const result = await this.authService.refresh(raw, extractMeta(req));
      return toSafeAuthPayload(res, this.tokens, result);
    } catch (err) {
      // Clear stale cookies on 401 (but preserve cookies on 409 concurrent contention)
      if (err && typeof err === "object" && "getStatus" in err && (err as { getStatus: () => number }).getStatus() === 401) {
        this.tokens.clearAuthCookies(res);
      }
      throw err;
    }
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post("logout")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Revoke the current refresh session and clear auth cookies" })
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[REFRESH_COOKIE_NAME];
    const result = await this.authService.logout(raw, extractMeta(req));
    this.tokens.clearAuthCookies(res);
    return result;
  }

  @ApiBearerAuth()
  @Post("logout-all")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Revoke all active sessions and invalidate issued access tokens" })
  async logoutAll(
    @CurrentAuth() auth: AuthContext,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.logoutAll(auth, extractMeta(req));
    this.tokens.clearAuthCookies(res);
    return result;
  }

  @ApiBearerAuth()
  @Get("me")
  @ApiOperation({ summary: "Return verified user profile, active business, role and permissions" })
  async me(@CurrentAuth() auth: AuthContext) {
    return this.authService.getMe(auth);
  }

  @ApiBearerAuth()
  @Get("tenants")
  @ApiOperation({ summary: "List all active business memberships for the authenticated user" })
  async tenants(@CurrentAuth() auth: AuthContext) {
    return this.authService.listTenants(auth);
  }

  @ApiBearerAuth()
  @Post("switch-tenant")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Switch active business workspace after server-side membership validation" })
  async switchTenant(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: SwitchTenantDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.switchTenant(auth, dto, extractMeta(req));
    return toSafeAuthPayload(res, this.tokens, result);
  }

  @ApiBearerAuth()
  @Post("change-password")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Change password, invalidate all prior sessions/tokens, and rotate session" })
  async changePassword(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: ChangePasswordDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.changePassword(auth, dto, extractMeta(req));
    return toSafeAuthPayload(res, this.tokens, result);
  }

  @ApiBearerAuth()
  @Get("sessions")
  @ApiOperation({ summary: "List active refresh sessions for the current user in the active business" })
  async sessions(@CurrentAuth() auth: AuthContext) {
    return this.authService.listSessions(auth);
  }

  @ApiBearerAuth()
  @Delete("sessions/:sessionId")
  @ApiOperation({ summary: "Revoke a specific active session" })
  async revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param("sessionId", ParseUUIDPipe) sessionId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.revokeSession(auth, sessionId, extractMeta(req));
  }
}
