import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{10,128}$/;
const PASSWORD_MSG =
  "Password must be 10-128 characters and include uppercase, lowercase, a number, and a symbol";

export class RegisterDto {
  @ApiProperty({ example: "Ceylon Loom Apparel" })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  businessName!: string;

  @ApiProperty({ example: "Amaya Perera" })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName!: string;

  @ApiProperty({ example: "amaya@ceylonloom.example" })
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: "StrongPass#2026" })
  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_MSG })
  password!: string;

  @ApiProperty({ example: "StrongPass#2026" })
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  passwordConfirm!: string;

  @ApiPropertyOptional({ example: "clothing", enum: ["retail", "clothing", "online", "electronics", "beauty", "other"] })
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

  @ApiProperty({ example: true })
  @IsBoolean()
  @Equals(true, { message: "You must accept the terms of service to register" })
  acceptTerms!: boolean;
}

export class LoginDto {
  @ApiProperty({ example: "nimali@lankalinen.example" })
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ example: "VelnoraDev#2026" })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @ApiPropertyOptional({ example: "lanka-linen" })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  tenantSlug?: string;
}

export class SwitchTenantDto {
  @ApiProperty({ example: "22222222-2222-4222-8222-222222222222" })
  @IsUUID()
  tenantId!: string;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @ApiProperty()
  @IsString()
  @Matches(PASSWORD_REGEX, { message: PASSWORD_MSG })
  newPassword!: string;

  @ApiProperty()
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPasswordConfirm!: string;
}
