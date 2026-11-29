import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from "class-validator";

export class UpdateTenantSettingsDto {
  @ApiPropertyOptional({ example: "Lanka Linen Flagship" })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional({ enum: ["retail", "clothing", "online", "electronics", "beauty", "other"] })
  @IsOptional()
  @IsIn(["retail", "clothing", "online", "electronics", "beauty", "other"])
  category?: string;

  @ApiPropertyOptional({ example: "LK" })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  country?: string;

  @ApiPropertyOptional({ example: "LKR" })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(10)
  currency?: string;

  @ApiPropertyOptional({ example: "Asia/Colombo" })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  timezone?: string;

  @ApiPropertyOptional({ example: 8 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  taxRate?: number;

  @ApiPropertyOptional({ example: "VAT" })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  taxLabel?: string;

  @ApiPropertyOptional({ example: 5 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  lowStockThreshold?: number;
}

export class UpdateMemberRoleDto {
  @ApiProperty({ description: "Target role UUID belonging to the current tenant" })
  @IsUUID()
  roleId!: string;
}
