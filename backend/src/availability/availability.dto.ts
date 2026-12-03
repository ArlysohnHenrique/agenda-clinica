import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, Max, Min, ValidateNested } from 'class-validator';

export class AvailabilityItemDto {
  @IsInt()
  @Min(0)
  @Max(6)
  weekday: number;

  @IsInt()
  @Min(0)
  @Max(24 * 60)
  startMinute: number;

  @IsInt()
  @Min(0)
  @Max(24 * 60)
  endMinute: number;

  @IsInt()
  @Min(10)
  @Max(240)
  slotMinutes: number;
}

export class ReplaceAvailabilityDto {
  @IsArray()
  @ArrayMaxSize(42)
  @ValidateNested({ each: true })
  @Type(() => AvailabilityItemDto)
  items: AvailabilityItemDto[];
}
