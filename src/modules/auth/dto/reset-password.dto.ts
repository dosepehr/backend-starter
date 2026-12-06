import { IsNewPassword } from './auth-fields.decorator';
import { VerifyOtpDto } from './verify-otp.dto';

export class ResetPasswordDto extends VerifyOtpDto {
  @IsNewPassword()
  newPassword: string;
}
