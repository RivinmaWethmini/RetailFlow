import { Body, Controller, Get, HttpCode, HttpStatus, Post, ServiceUnavailableException } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Public } from "../auth/decorators/auth.decorators";
import { HealthService } from "./health.service";
import { ValidationProbeDto } from "./dto/echo-validation.dto";

@ApiTags("Foundation & Health")
@Public()
@Controller({ path: "health", version: "1" })
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: "API liveness probe" })
  @ApiResponse({ status: 200, description: "Service is running" })
  getHealth() {
    return this.healthService.getLiveness();
  }

  @Get("ready")
  @ApiOperation({ summary: "API & PostgreSQL readiness check" })
  @ApiResponse({ status: 200, description: "Service and database are reachable" })
  @ApiResponse({ status: 503, description: "Database is unreachable" })
  async getReadiness() {
    const result = await this.healthService.getReadiness();
    if (result.status !== "ready") {
      throw new ServiceUnavailableException("Database connectivity check failed");
    }
    return result;
  }

  @Post("validate")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Input validation contract check (no data persisted)" })
  @ApiResponse({ status: 200, description: "Payload passed strict DTO validation" })
  @ApiResponse({ status: 400, description: "Validation failed" })
  validateContract(@Body() dto: ValidationProbeDto) {
    return {
      validated: true,
      businessName: dto.businessName,
    };
  }
}
