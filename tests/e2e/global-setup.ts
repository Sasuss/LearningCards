import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain JS helper without type declarations
import { makeFixtures } from '../../scripts/make-fixtures.mjs';

export const FIXTURES = fileURLToPath(new URL('./.generated', import.meta.url));

export default async function globalSetup() {
  if (!existsSync(join(FIXTURES, 'signs.zip'))) await makeFixtures(FIXTURES);
}
