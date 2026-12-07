import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

/**
 * Field rules shared by every auth DTO, so signup, login, reset and profile
 * update cannot drift apart.
 */
interface FieldOptions {
  /** May be omitted (PATCH-style DTOs). */
  optional?: boolean;
  /**
   * Validated, and required, only when this returns true; skipped otherwise.
   * (`optional` cannot express this: IsOptional skips every rule, including
   * conditional ones, whenever the value is missing.)
   */
  requiredIf?: Parameters<typeof ValidateIf>[0];
}

const presence = ({ optional, requiredIf }: FieldOptions) => {
  if (requiredIf) return [ValidateIf(requiredIf)];
  return optional ? [IsOptional()] : [];
};

const field = (
  example: string,
  options: FieldOptions,
  ...rules: PropertyDecorator[]
) =>
  applyDecorators(
    ApiProperty({
      example,
      required: !options.optional && !options.requiredIf,
    }),
    ...presence(options),
    IsString(),
    ...rules,
  );

const MOBILE = /^09\d{9}$/;
const OTP_CODE = /^\d{6}$/;
const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).+$/;

export const IsMobile = (options: FieldOptions = {}) =>
  field(
    '09123456789',
    options,
    Matches(MOBILE, { message: 'Invalid mobile number format' }),
  );

export const IsOtpCode = (options: FieldOptions = {}) =>
  field(
    '123456',
    options,
    Matches(OTP_CODE, { message: 'OTP must be 6 digits' }),
  );

export const IsUsername = (options: FieldOptions = {}) =>
  field('john_doe', options, Length(3, 20));

/** A password being set: 8–64 characters with upper, lower, digit and symbol. */
export const IsNewPassword = (options: FieldOptions = {}) =>
  field(
    'SecurePass123!',
    options,
    MinLength(8),
    // bcrypt ignores everything after 72 bytes.
    MaxLength(64),
    Matches(STRONG_PASSWORD, {
      message:
        'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character',
    }),
  );

/** An existing password being checked; strength rules may have changed since it was set. */
export const IsExistingPassword = (options: FieldOptions = {}) =>
  field('SecurePass123!', options, IsNotEmpty(), MaxLength(64));

export const IsEmailAddress = (options: FieldOptions = {}) =>
  field('john@example.com', options, IsEmail(), MaxLength(100));
