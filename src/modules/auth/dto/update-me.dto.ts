import { IsString } from 'class-validator';
import { IsEqualTo } from '@/common/validators/is-equal-to.validator';
import {
  IsExistingPassword,
  IsEmailAddress,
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
  @IsExistingPassword({ optional: true })
  @IsString({ validateIf: changingPassword })
  oldPassword?: string;

  @IsNewPassword({ optional: true })
  newPassword?: string;

  /** Required when `newPassword` is sent; must match it. */
  @IsEqualTo('newPassword', {
    message: 'Passwords do not match',
    validateIf: changingPassword,
  })
  rePassword?: string;
}
