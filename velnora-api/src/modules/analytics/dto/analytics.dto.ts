import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from "class-validator";

export class AnalyticsDateQueryDto {
  @IsOptional()
  @IsString()
  dateFrom?: string;

  @IsOptional()
  @IsString()
  dateTo?: string;

  @IsOptional()
  @IsIn(["daily", "weekly", "monthly", "yearly"])
  granularity?: "daily" | "weekly" | "monthly" | "yearly";
}

export class FashionAnalyticsQueryDto extends AnalyticsDateQueryDto {
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  productId?: string;
}

export class DeadStockQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(365)
  daysThreshold?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  minQty?: number;
}

export const REPORT_TYPES = [
  "sales",
  "gross-profit",
  "expenses",
  "operating-profit",
  "cash-collection",
  "inventory-valuation",
  "customer-balances",
  "supplier-balances",
  "cod-settlements",
] as const;

export type ReportType = (typeof REPORT_TYPES)[number];

