import { BadRequestException } from '@nestjs/common';
import { ListQueryPipe } from './list-query.decorator';
import { ListQueryDto } from './list-query.dto';

describe('ListQueryPipe', () => {
  const pipe = new ListQueryPipe();

  it('applies defaults and keeps every other param as a filter', async () => {
    const query = await pipe.transform({
      role: 'ADMIN',
      createdAt: { $gte: '2024-01-01' },
    });
    expect(query).toBeInstanceOf(ListQueryDto);
    expect(query).toMatchObject({
      page: 1,
      limit: 10,
      filters: { role: 'ADMIN', createdAt: { $gte: '2024-01-01' } },
    });
  });

  it('converts list params from query strings', async () => {
    const query = await pipe.transform({
      page: '2',
      limit: '50',
      ordering: '-id',
      search: 'jo',
      withDeleted: 'true',
    });
    expect(query).toMatchObject({
      page: 2,
      limit: 50,
      ordering: '-id',
      search: 'jo',
      withDeleted: true,
      filters: {},
    });
  });

  it('rejects invalid list params with field errors', async () => {
    const error = (await pipe
      .transform({ page: '0', limit: '500', search: 'x'.repeat(101) })
      .catch((e: unknown) => e)) as BadRequestException;
    expect(error).toBeInstanceOf(BadRequestException);
    expect(Object.keys(error.getResponse() as object)).toContain('message');
    expect(
      Object.keys((error.getResponse() as { message: object }).message),
    ).toEqual(expect.arrayContaining(['page', 'limit', 'search']));
  });
});
