import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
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

export class HealthScoreQueryDto {
  @IsOptional()
  @IsString()
  dateFrom?: string;

  @IsOptional()
  @IsString()
  dateTo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  wSales?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  wMargins?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  wInventory?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  wDelivery?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  wCash?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  wRetention?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  wExpenses?: number;
}

export class WhatIfSimulationDto {
  @IsOptional()
  @IsString()
  dateFrom?: string;

  @IsOptional()
  @IsString()
  dateTo?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(-80)
  @Max(200)
  sellingPriceChangePct!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-80)
  @Max(200)
  purchaseCostChangePct!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(80)
  discountPct!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(300)
  salesQuantityChangePct!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-100)
  @Max(200)
  deliveryChargeChangePct?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-100)
  @Max(200)
  deliveryCostChangePct?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-80)
  @Max(200)
  operatingExpensesChangePct?: number;
}

export class ReorderAssistantQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(180)
  lookbackDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(60)
  safetyStockDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(120)
  targetCoverDays?: number;
}

export class DraftPoLineDto {
  @IsUUID()
  variantId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  orderedQuantity!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost!: number;
}

export class CreateDraftPoFromReorderDto {
  @IsUUID()
  supplierId!: string;

  @IsOptional()
  @IsUUID()
  locationId?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => DraftPoLineDto)
  items!: DraftPoLineDto[];
}

export class BusinessAssistantChatDto {
  @IsString()
  @MinLength(1)
  @MaxLength(600)
  message!: string;

  @IsOptional()
  @IsIn(["en", "si"])
  language?: "en" | "si";
}

export class AssistantChatDto {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  message!: string;
}

