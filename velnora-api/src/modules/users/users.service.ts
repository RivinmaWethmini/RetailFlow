import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import type { AuthContext } from "../auth/auth.types";
import { AuditService } from "../auth/services/audit.service";
import { UpdateProfileDto } from "./dto/update-profile.dto";

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getProfile(auth: AuthContext) {
    const user = await this.prisma.user.findUnique({
      where: { id: auth.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        createdAt: true,
      },
    });
    if (!user) throw new NotFoundException("User not found");
    return user;
  }

  async updateProfile(auth: AuthContext, dto: UpdateProfileDto, requestId?: string) {
    const updated = await this.prisma.user.update({
      where: { id: auth.userId },
      data: { fullName: dto.fullName.trim() },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        updatedAt: true,
      },
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorUserId: auth.userId,
      action: "user.profile_updated",
      outcome: "SUCCESS",
      resourceType: "user",
      resourceId: auth.userId,
      requestId,
      metadata: { updatedFields: ["fullName"] },
    });

    return updated;
  }
}
