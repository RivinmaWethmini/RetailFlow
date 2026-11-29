import type { RequestWithId } from "../../common/middleware/request-id.middleware";
import type { PermissionCode } from "./permissions.registry";

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  tokenVersion: number;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  membershipId: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  sessionId: string;
  permissions: PermissionCode[];
}

export interface AuthenticatedRequest extends RequestWithId {
  auth?: AuthContext;
  cookies: Record<string, string | undefined>;
}

/**
 * Deferred Phase 3.3+ extension contracts (not exposed as fake HTTP endpoints in Phase 3.2).
 * Email delivery, SMS/TOTP MFA, and employee invitations will implement these interfaces
 * when infrastructure is provisioned.
 */
export interface IEmailVerificationService {
  issueVerificationToken(userId: string, email: string): Promise<void>;
  verifyEmailToken(token: string): Promise<boolean>;
}

export interface IPasswordResetService {
  requestPasswordReset(normalizedEmail: string): Promise<void>;
  completePasswordReset(token: string, newPassword: string): Promise<void>;
}

export interface IMfaService {
  beginTotpEnrollment(userId: string): Promise<{ secret: string; otpauthUri: string }>;
  verifyTotpCode(userId: string, code: string): Promise<boolean>;
}

export interface IEmployeeInvitationService {
  createInvitation(tenantId: string, actorUserId: string, email: string, roleId: string): Promise<{ invitationId: string }>;
  acceptInvitation(token: string, userId: string): Promise<void>;
}
