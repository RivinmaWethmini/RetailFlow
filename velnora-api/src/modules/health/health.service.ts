import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";

@Injectable()
export class HealthService {
  private readonly startedAt = Date.now();

  constructor(private readonly prisma: PrismaService) {}

  getLiveness() {
    return {
      status: "ok",
      service: "velnora-api",
      product: "Velnora Intelligent Business Suite",
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
    };
  }

  async getReadiness() {
    const db = await this.prisma.ping();
    return {
      status: db.connected ? "ready" : "degraded",
      service: "velnora-api",
      checks: {
        database: {
          status: db.connected ? "up" : "down",
          latencyMs: db.latencyMs,
        },
      },
    };
  }
}
