import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain JS helper without type declarations
import { makeFixtures } from '../../scripts/make-fixtures.mjs';

export const FIXTURES = fileURLToPath(new URL('./.generated', import.meta.url));

export default async function globalSetup() {
  const expected = ['signs.zip', 'cp852.zip', 'OneDrive_1_11-26-2026.zip'];
  if (!expected.every((f) => existsSync(join(FIXTURES, f)))) await makeFixtures(FIXTURES);
}
