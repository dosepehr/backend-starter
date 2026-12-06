import { IsMobile } from './auth-fields.decorator';

export class MobileDto {
  @IsMobile()
  mobile: string;
}
