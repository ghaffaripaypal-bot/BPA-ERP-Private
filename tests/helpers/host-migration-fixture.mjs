import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseMigrations } from '../../deployment/node-host/release-migrations.mjs';

const drizzle = new URL('../../drizzle/', import.meta.url);

export function stageHostMigrationFixture(test) {
  const directory = mkdtempSync(join(tmpdir(), 'bpa-host-migrations-'));
  test.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const { file, source } of releaseMigrations) {
    copyFileSync(new URL(source || file, drizzle), join(directory, file));
  }
  return pathToFileURL(directory + sep);
}
