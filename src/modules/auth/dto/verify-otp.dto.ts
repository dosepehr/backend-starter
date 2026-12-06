import { IsOtpCode } from './auth-fields.decorator';
import { MobileDto } from './mobile.dto';

export class VerifyOtpDto extends MobileDto {
  @IsOtpCode()
  otp: string;
}
