import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { CsrfGuard } from "./guards/csrf.guard";
import { JwtAuthGuard } from "./guards/jwt-auth.guard";
import { PermissionsGuard } from "./guards/permissions.guard";
import { AuditService } from "./services/audit.service";
import { AuthService } from "./services/auth.service";
import { PasswordService } from "./services/password.service";
import { TokenService } from "./services/token.service";

@Module({
  controllers: [AuthController],
  providers: [
    PasswordService,
    TokenService,
    AuditService,
    AuthService,
    CsrfGuard,
    JwtAuthGuard,
    PermissionsGuard,
  ],
  exports: [PasswordService, TokenService, AuditService, AuthService, JwtAuthGuard, PermissionsGuard],
})
export class AuthModule {}
