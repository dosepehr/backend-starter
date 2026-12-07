import { readdirSync } from 'fs';
import { join } from 'path';
import { getMetadataArgsStorage } from 'typeorm';
import { AuditableEntity } from './auditable.entity';

/** Every *.entity.ts under src/, so new entities are checked automatically. */
function entityFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entityFiles(path);
    return entry.name.endsWith('.entity.ts') ? [path] : [];
  });
}

describe('entities', () => {
  beforeAll(async () => {
    for (const file of entityFiles(join(__dirname, '..'))) await import(file);
  });

  const entities = () =>
    getMetadataArgsStorage()
      .tables.filter((table) => table.type === 'regular')
      .map((table) => table.target as { name: string; prototype: unknown });

  it('are found', () => {
    expect(entities().map((e) => e.name)).toEqual(
      expect.arrayContaining(['User', 'File']),
    );
  });

  it('all extend AuditableEntity (id, timestamps, soft delete, audit trail)', () => {
    const notAuditable = entities()
      .filter((entity) => !(entity.prototype instanceof AuditableEntity))
      .map((entity) => entity.name);
    expect(notAuditable).toEqual([]);
  });
});
