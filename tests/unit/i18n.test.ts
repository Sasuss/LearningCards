import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../src/i18n/en.json';
import cs from '../../src/i18n/cs.json';

type Tree = { [k: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out.set(key, v);
    else for (const [kk, vv] of flatten(v, key)) out.set(kk, vv);
  }
  return out;
}

const PLURAL = /_(zero|one|two|few|many|other)$/;
const baseKeys = (m: Map<string, string>) => new Set([...m.keys()].map((k) => k.replace(PLURAL, '')));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.tsx?$/.test(p) ? [p] : [];
  });
}

const DYNAMIC: Record<string, string[]> = {
  'drive.error.${e.code}': ['no-key', 'bad-key', 'not-found', 'forbidden', 'quota', 'not-folder', 'network'].map((c) => `drive.error.${c}`),
  'stage.${s}': ['new', 'learning', 'young', 'mature'].map((s) => `stage.${s}`),
  'units.${parts.unit}': ['min', 'hour', 'day', 'month', 'year'].map((u) => `units.${u}`),
};

function usedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const file of sourceFiles(join(__dirname, '../../src'))) {
    const text = readFileSync(file, 'utf-8');
    for (const m of text.matchAll(/\bt\(\s*[`']([^`']+)[`']/g)) {
      for (const k of DYNAMIC[m[1]] ?? [m[1]]) keys.add(k);
    }
    for (const m of text.matchAll(/key:\s*'([a-z]+\.[A-Za-z.]+)'/g)) keys.add(m[1]);
  }
  return keys;
}

describe('translations', () => {
  const enKeys = baseKeys(flatten(en as Tree));
  const csKeys = baseKeys(flatten(cs as Tree));

  it('defines every key used in the code, in both languages', () => {
    const used = [...usedKeys()];
    expect(used.length).toBeGreaterThan(100);
    expect(used.filter((k) => !enKeys.has(k))).toEqual([]);
    expect(used.filter((k) => !csKeys.has(k))).toEqual([]);
  });

  it('has the same keys in English and Czech', () => {
    expect([...enKeys].filter((k) => !csKeys.has(k))).toEqual([]);
    expect([...csKeys].filter((k) => !enKeys.has(k))).toEqual([]);
  });

  it('gives Czech plurals the one/few/other forms', () => {
    const flat = flatten(cs as Tree);
    const plural = [...flat.keys()].filter((k) => k.endsWith('_one')).map((k) => k.replace(/_one$/, ''));
    for (const k of plural) {
      expect(flat.has(`${k}_few`), `${k}_few`).toBe(true);
      expect(flat.has(`${k}_other`), `${k}_other`).toBe(true);
    }
  });
});
