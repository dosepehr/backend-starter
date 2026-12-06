import {
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DocsErrors } from '@/common/decorators/docs-errors.decorator';
import { DocsResponse } from '@/common/decorators/docs-response.decorator';
import { DocsList } from '@/database/query/docs-list.decorator';
import { ListQuery } from '@/database/query/list-query.decorator';
import { Roles } from '@/modules/auth/decorators/roles.decorator';
import { User } from './entities/user.entity';
import { UserRole } from './enums/user-role.enum';
import { USER_LIST_CONFIG } from './users.list-config';
import { UsersService } from './users.service';

/** Admin user management; also the reference example of the list toolkit. */
@ApiTags('Users')
@Roles(UserRole.ADMIN)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @DocsList('Users retrieved successfully', User)
  @DocsErrors(400, 401, 403)
  findAll(@ListQuery() query: ListQuery) {
    return this.usersService.findAll(query, USER_LIST_CONFIG);
  }

  @Delete(':id')
  @DocsResponse('User deleted successfully', User)
  @DocsErrors(401, 403, 404)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.softRemove(id);
  }

  @Patch(':id/recover')
  @DocsResponse('User recovered successfully', User)
  @DocsErrors(400, 401, 403, 404)
  recover(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.recover(id);
  }
}
