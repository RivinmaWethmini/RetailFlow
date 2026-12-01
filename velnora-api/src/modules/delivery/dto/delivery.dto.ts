import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { ShipmentStatus } from "@prisma/client";

export class CreateCourierDto {
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toUpperCase() : value))
  code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(140)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  trackingUrlTemplate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  defaultRate?: number;
}

export class UpdateCourierDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(140)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  trackingUrlTemplate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  defaultRate?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ShipmentItemInputDto {
  @IsUUID()
  orderItemId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  quantity!: number;
}

export class CreateShipmentDto {
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ShipmentItemInputDto)
  items?: ShipmentItemInputDto[];

  @IsOptional()
  @IsUUID()
  courierId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  codAmount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  packingNotes?: string;
}

export class VerifyScanDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  code?: string;

  @IsOptional()
  @IsUUID()
  shipmentItemId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  quantity?: number;
}

export class ConfirmPackedDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500000)
  weightGrams?: number;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  packingNotes?: string;

  @IsOptional()
  @IsBoolean()
  verifyAllItems?: boolean;
}

export class DispatchShipmentDto {
  @IsOptional()
  @IsUUID()
  courierId?: string;

  @IsString()
  @MinLength(3)
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  trackingNumber!: string;

  @IsOptional()
  @IsDateString()
  estimatedDeliveryStart?: string;

  @IsOptional()
  @IsDateString()
  estimatedDeliveryEnd?: string;

  @IsOptional()
  @IsString()
  @MaxLength(140)
  locationLabel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;
}

export class AppendShipmentEventDto {
  @IsEnum(ShipmentStatus)
  status!: ShipmentStatus;

  @IsString()
  @MinLength(2)
  @MaxLength(140)
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(140)
  locationLabel?: string;

  @IsOptional()
  @IsDateString()
  occurredAt?: string;
}

export class ListShipmentsQueryDto {
  @IsOptional()
  @IsEnum(ShipmentStatus)
  status?: ShipmentStatus;

  @IsOptional()
  @IsUUID()
  courierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class IssueTrackingTokenDto {
  @IsOptional()
  @IsBoolean()
  rotate?: boolean;
}
