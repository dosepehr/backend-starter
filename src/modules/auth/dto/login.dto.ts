import { IsExistingPassword } from './auth-fields.decorator';
import { MobileDto } from './mobile.dto';

export class LoginDto extends MobileDto {
  @IsExistingPassword()
  password: string;
}
