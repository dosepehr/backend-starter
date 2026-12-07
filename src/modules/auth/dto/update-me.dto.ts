import { IsString, ValidateIf } from 'class-validator';
import { IsEqualTo } from '@/common/validators/is-equal-to.validator';
import {
  IsEmailAddress,
  IsExistingPassword,
  IsNewPassword,
  IsUsername,
} from './auth-fields.decorator';

const changingPassword = (dto: UpdateMeDto) => dto.newPassword !== undefined;

/** Every field is optional; `email: null` clears the email. */
export class UpdateMeDto {
  @IsUsername({ optional: true })
  name?: string;

  @IsEmailAddress({ optional: true })
  email?: string | null;

  /** Required when `newPassword` is sent. */
  @IsExistingPassword({ requiredIf: changingPassword })
  oldPassword?: string;

  @IsNewPassword({ optional: true })
  newPassword?: string;

  /** Required when `newPassword` is sent; must match it. */
  @ValidateIf(changingPassword)
  @IsString()
  @IsEqualTo('newPassword', { message: 'Passwords do not match' })
  rePassword?: string;
}
