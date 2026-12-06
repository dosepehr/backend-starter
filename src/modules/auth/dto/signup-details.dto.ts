import { IsNewPassword, IsUsername } from './auth-fields.decorator';
import { MobileDto } from './mobile.dto';

export class SignupDetailsDto extends MobileDto {
  @IsUsername()
  name: string;

  @IsNewPassword()
  password: string;
}
