import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Swagger shapes of the auth responses. Handlers return plain objects.

export class TokenResponseDto {
  @ApiProperty()
  accessToken: string;

  @ApiProperty({ description: 'Opaque, single use; rotated by /auth/refresh' })
  refreshToken: string;

  @ApiProperty({
    description:
      'Access token expiry as a Unix timestamp (seconds), for silent-refresh scheduling.',
    example: 1793930300,
  })
  sessionExpiry: number;
}

export class OtpSentResponseDto {
  @ApiPropertyOptional({
    description:
      'The code itself. Only outside production; in production it goes by SMS only.',
    example: '123456',
  })
  otp?: string;
}

export class CheckMobileResponseDto extends OtpSentResponseDto {
  @ApiProperty({ enum: ['login', 'signup'], example: 'login' })
  action: 'login' | 'signup';
}

export class SessionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: '203.0.113.7' })
  ip: string;

  @ApiProperty({ example: 'Mozilla/5.0 …' })
  userAgent: string;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  lastUsedAt: string;

  @ApiProperty({ description: 'True for the session making this request' })
  current: boolean;
}
