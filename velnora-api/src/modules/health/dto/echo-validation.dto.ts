import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";

export class ValidationProbeDto {
  @ApiProperty({ example: "Lanka Linen Co.", minLength: 2, maxLength: 80 })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  businessName!: string;

  @ApiProperty({ example: "owner@lankalinen.example" })
  @IsEmail()
  contactEmail!: string;
}
