import { describe, expect, it } from 'vitest';
import {
  deriveTitle,
  hasNumberPrefix,
  naturalCompare,
  normalizeTitle,
  stripNumberPrefix,
} from '../../src/import/deriveTitle';
import { decodeCp852, decodeLegacyFilename } from '../../src/import/cp852';
import { isJunkPath, mediaKindOf, mimeFor } from '../../src/import/media';

describe('deriveTitle', () => {
  it('uses the file name without extension', () => {
    expect(deriveTitle('gold.mp4')).toBe('gold');
    expect(deriveTitle('Chapter 1/gold.MP4')).toBe('gold');
    expect(deriveTitle('C:\\videos\\silver.webm')).toBe('silver');
    expect(deriveTitle('good.morning.mov')).toBe('good.morning');
  });

  it('turns underscores into spaces and collapses whitespace', () => {
    expect(deriveTitle('good_morning.mp4')).toBe('good morning');
    expect(deriveTitle('  thank   you .mp4')).toBe('thank you');
  });

  it('normalises decomposed (macOS) diacritics to NFC', () => {
    const nfd = 'žlutá.mp4'.normalize('NFD');
    expect(nfd.length).toBeGreaterThan('žlutá.mp4'.length);
    expect(deriveTitle(nfd)).toBe('žlutá'.normalize('NFC'));
  });

  it('strips numbering prefixes only when asked', () => {
    expect(deriveTitle('01_gold.mp4')).toBe('01 gold');
    expect(deriveTitle('01_gold.mp4', true)).toBe('gold');
    expect(deriveTitle('01 - gold.mp4', true)).toBe('gold');
    expect(deriveTitle('1. gold.mp4', true)).toBe('gold');
    expect(deriveTitle('3) gold.mp4', true)).toBe('gold');
  });

  it('never strips a title down to nothing', () => {
    expect(deriveTitle('1.mp4', true)).toBe('1');
    expect(deriveTitle('10.mp4', true)).toBe('10');
    expect(stripNumberPrefix('3D')).toBe('3D');
    expect(hasNumberPrefix('3D tisk')).toBe(false);
    expect(hasNumberPrefix('12')).toBe(false);
    expect(hasNumberPrefix('12 dvanáct')).toBe(true);
  });

  it('normalizes titles for matching', () => {
    expect(normalizeTitle(' Gold_Medal ')).toBe('gold medal');
  });

  it('sorts naturally', () => {
    const list = ['10 ten', '2 two', '1 one'];
    expect(list.sort(naturalCompare)).toEqual(['1 one', '2 two', '10 ten']);
  });
});

describe('zip filename decoding', () => {
  it('decodes CP852 (Czech Windows zips)', () => {
    // 'žluťoučký kůň ŘEČ' encoded with Python's cp852 codec
    const bytes = new Uint8Array([167, 108, 117, 156, 111, 117, 159, 107, 236, 32, 107, 133, 229, 32, 252, 69, 172]);
    expect(decodeCp852(bytes)).toBe('žluťoučký kůň ŘEČ');
    expect(decodeLegacyFilename(bytes)).toBe('žluťoučký kůň ŘEČ');
  });

  it('prefers valid UTF-8', () => {
    expect(decodeLegacyFilename(new TextEncoder().encode('žlutá.mp4'))).toBe('žlutá.mp4');
  });
});

describe('media detection', () => {
  it('detects kinds by extension and MIME', () => {
    expect(mediaKindOf('a.mp4')).toBe('video');
    expect(mediaKindOf('a.MOV')).toBe('video');
    expect(mediaKindOf('a.mp3')).toBe('audio');
    expect(mediaKindOf('a.gif')).toBe('image');
    expect(mediaKindOf('a.txt')).toBeNull();
    expect(mediaKindOf('noext', 'video/webm')).toBe('video');
    expect(mimeFor('x.m4v')).toBe('video/mp4');
  });

  it('flags system junk', () => {
    expect(isJunkPath('__MACOSX/Chapter 1/._gold.mp4')).toBe(true);
    expect(isJunkPath('Chapter 1/.DS_Store')).toBe(true);
    expect(isJunkPath('Thumbs.db')).toBe(true);
    expect(isJunkPath('Chapter 1/gold.mp4')).toBe(false);
  });
});
