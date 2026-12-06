import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { MobileDto } from './mobile.dto';

const RESENDABLE = ['login', 'signup'] as const;

export class ResendOtpDto extends MobileDto {
  @ApiProperty({ enum: RESENDABLE, example: 'login' })
  @IsIn(RESENDABLE)
  type: (typeof RESENDABLE)[number];
}
