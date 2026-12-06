import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ClientInfo } from '@/common/decorators/client-info.decorator';
import { DocsErrors } from '@/common/decorators/docs-errors.decorator';
import { DocsResponse } from '@/common/decorators/docs-response.decorator';
import { User } from '../users/entities/user.entity';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import {
  CheckMobileResponseDto,
  OtpSentResponseDto,
  SessionResponseDto,
  TokenResponseDto,
} from './dto/auth-responses.dto';
import { LoginDto } from './dto/login.dto';
import { MobileDto } from './dto/mobile.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SignupDetailsDto } from './dto/signup-details.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { type AuthenticatedUser } from './interfaces/authenticated-user.interface';
import { AuthService } from './services/auth.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // Login

  @Public()
  @Post('check-mobile')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Mobile checked successfully', CheckMobileResponseDto)
  @DocsErrors(400, 429)
  checkMobile(@Body() dto: MobileDto) {
    return this.authService.checkMobile(dto.mobile);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Logged in successfully', TokenResponseDto)
  @DocsErrors(400, 401, 429)
  login(@Body() dto: LoginDto, @ClientInfo() client: ClientInfo) {
    return this.authService.login(dto, client);
  }

  @Public()
  @Post('login/otp/verify')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('OTP verified, logged in successfully', TokenResponseDto)
  @DocsErrors(400, 401, 404, 429)
  verifyOtpLogin(@Body() dto: VerifyOtpDto, @ClientInfo() client: ClientInfo) {
    return this.authService.loginWithOtp(dto, client);
  }

  @Public()
  @Post('otp/resend')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('OTP resent successfully', OtpSentResponseDto)
  @DocsErrors(400, 404, 409, 429)
  resendOtp(@Body() dto: ResendOtpDto) {
    return this.authService.resendOtp(dto.mobile, dto.type);
  }

  // Signup

  @Public()
  @Post('signup/details')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Signup details saved, OTP sent', OtpSentResponseDto)
  @DocsErrors(400, 409, 429)
  saveSignupDetails(@Body() dto: SignupDetailsDto) {
    return this.authService.startSignup(dto);
  }

  @Public()
  @Post('signup/verify')
  @HttpCode(HttpStatus.CREATED)
  @DocsResponse('Account created successfully', TokenResponseDto, {
    status: 201,
  })
  @DocsErrors(400, 401, 404, 409, 429)
  completeSignup(@Body() dto: VerifyOtpDto, @ClientInfo() client: ClientInfo) {
    return this.authService.completeSignup(dto, client);
  }

  // Tokens and sessions

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Tokens refreshed successfully', TokenResponseDto)
  @DocsErrors(400, 401)
  refresh(@Body() dto: RefreshTokenDto, @ClientInfo() client: ClientInfo) {
    return this.authService.refresh(dto.refreshToken, client);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Logged out successfully')
  @DocsErrors(401)
  logout(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.logout(user);
  }

  @Get('sessions')
  @DocsResponse('Active sessions retrieved', SessionResponseDto, {
    isArray: true,
  })
  @DocsErrors(401)
  getSessions(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getSessions(user);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Session revoked successfully')
  @DocsErrors(400, 401, 404)
  revokeSession(
    @Param('id', ParseUUIDPipe) sessionId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.authService.revokeSession(user, sessionId);
  }

  // Profile

  @Get('me')
  @DocsResponse('Profile retrieved successfully', User)
  @DocsErrors(401, 404)
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getMe(user);
  }

  @Patch('me')
  @DocsResponse('Profile updated successfully', User)
  @DocsErrors(400, 401, 409)
  updateMe(@Body() dto: UpdateMeDto, @CurrentUser() user: AuthenticatedUser) {
    return this.authService.updateMe(user, dto);
  }

  // Password recovery

  @Public()
  @Post('password/forgot')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Password reset OTP sent successfully', OtpSentResponseDto)
  @DocsErrors(400, 404, 429)
  forgotPassword(@Body() dto: MobileDto) {
    return this.authService.forgotPassword(dto.mobile);
  }

  @Public()
  @Post('password/reset')
  @HttpCode(HttpStatus.OK)
  @DocsResponse('Password reset successfully', TokenResponseDto)
  @DocsErrors(400, 401, 404, 429)
  resetPassword(
    @Body() dto: ResetPasswordDto,
    @ClientInfo() client: ClientInfo,
  ) {
    return this.authService.resetPassword(dto, client);
  }
}
