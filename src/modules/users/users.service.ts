import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ErrorCode } from '@/common/exceptions/error-code.enum';
import { BaseService } from '@/database/base.service';
import { User } from './entities/user.entity';

type UniqueField = 'mobile' | 'name' | 'email';

const TAKEN: Record<UniqueField, [message: string, code: ErrorCode]> = {
  mobile: ['Mobile is already registered', ErrorCode.MOBILE_TAKEN],
  name: ['Username is already taken', ErrorCode.USERNAME_TAKEN],
  email: ['Email is already taken', ErrorCode.EMAIL_TAKEN],
};

@Injectable()
export class UsersService extends BaseService<User> {
  constructor(@InjectRepository(User) repository: Repository<User>) {
    super(repository);
  }

  findById(id: number): Promise<User | null> {
    return this.repository.findOneBy({ id });
  }

  findByMobile(mobile: string): Promise<User | null> {
    return this.repository.findOneBy({ mobile });
  }

  async getById(id: number): Promise<User> {
    return this.orNotFound(await this.findById(id));
  }

  async getByMobile(mobile: string): Promise<User> {
    return this.orNotFound(await this.findByMobile(mobile));
  }

  /** Same as a lookup, but also loads the password hash. */
  findWithPassword(
    where: { id: number } | { mobile: string },
  ): Promise<User | null> {
    return this.repository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where(where)
      .getOne();
  }

  create(data: Pick<User, 'mobile' | 'name' | 'password'>): Promise<User> {
    return this.repository.save(this.repository.create(data));
  }

  async updateProfile(
    id: number,
    changes: { name?: string; email?: string | null },
  ): Promise<User> {
    await this.assertAvailable(changes, id);

    const user = await this.getById(id);
    if (changes.name !== undefined) user.name = changes.name;
    if (changes.email !== undefined) user.email = changes.email;
    return this.repository.save(user);
  }

  async setPassword(id: number, passwordHash: string): Promise<void> {
    await this.repository.update(id, { password: passwordHash });
  }

  /**
   * Throws 409 if a value is used by another user, soft-deleted ones
   * included (they still hold the unique index).
   */
  async assertAvailable(
    fields: Partial<Record<UniqueField, string | null>>,
    exceptUserId?: number,
  ): Promise<void> {
    for (const [field, value] of Object.entries(fields) as [
      UniqueField,
      string | null,
    ][]) {
      if (value === undefined || value === null) continue;

      const owner = await this.repository.findOne({
        where: { [field]: value },
        withDeleted: true,
        select: { id: true },
      });
      if (owner && owner.id !== exceptUserId) {
        const [message, errorCode] = TAKEN[field];
        throw new ConflictException(message, { errorCode });
      }
    }
  }

  private orNotFound(user: User | null): User {
    if (!user) {
      throw new NotFoundException('User not found', {
        errorCode: ErrorCode.USER_NOT_FOUND,
      });
    }
    return user;
  }
}
