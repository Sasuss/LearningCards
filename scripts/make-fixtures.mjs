/**
 * Generates small test videos and zips for manual testing and the E2E tests.
 *
 *   node scripts/make-fixtures.mjs [outDir]      (default: tests/e2e/.generated)
 *
 * Videos are recorded in headless Chromium (canvas + MediaRecorder), so no ffmpeg is needed.
 * Output:
 *   videos/Lekce 1/*.webm, videos/Lekce 2/*.webm   - a folder to import
 *   signs.zip     - "Znaky/Lekce 1/...", "Znaky/Lekce 2/..." with UTF-8 names
 *   cp852.zip     - names stored in CP852 without the UTF-8 flag (like Czech Windows)
 *   OneDrive_1_11-26-2026.zip - like a OneDrive download of two selected chapter folders
 */
import { chromium } from '@playwright/test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';

const CHAPTERS = {
  'Lekce 1': ['gold', 'silver', 'žlutá', 'good_morning'],
  'Lekce 2': ['red', 'blue', 'kůň'],
};

const CP852 = [
  0x00c7, 0x00fc, 0x00e9, 0x00e2, 0x00e4, 0x016f, 0x0107, 0x00e7, 0x0142, 0x00eb, 0x0150, 0x0151, 0x00ee, 0x0179, 0x00c4, 0x0106,
  0x00c9, 0x0139, 0x013a, 0x00f4, 0x00f6, 0x013d, 0x013e, 0x015a, 0x015b, 0x00d6, 0x00dc, 0x0164, 0x0165, 0x0141, 0x00d7, 0x010d,
  0x00e1, 0x00ed, 0x00f3, 0x00fa, 0x0104, 0x0105, 0x017d, 0x017e, 0x0118, 0x0119, 0x00ac, 0x017a, 0x010c, 0x015f, 0x00ab, 0x00bb,
  0x2591, 0x2592, 0x2593, 0x2502, 0x2524, 0x00c1, 0x00c2, 0x011a, 0x015e, 0x2563, 0x2551, 0x2557, 0x255d, 0x017b, 0x017c, 0x2510,
  0x2514, 0x2534, 0x252c, 0x251c, 0x2500, 0x253c, 0x0102, 0x0103, 0x255a, 0x2554, 0x2569, 0x2566, 0x2560, 0x2550, 0x256c, 0x00a4,
  0x0111, 0x0110, 0x010e, 0x00cb, 0x010f, 0x0147, 0x00cd, 0x00ce, 0x011b, 0x2518, 0x250c, 0x2588, 0x2584, 0x0162, 0x016e, 0x2580,
  0x00d3, 0x00df, 0x00d4, 0x0143, 0x0144, 0x0148, 0x0160, 0x0161, 0x0154, 0x00da, 0x0155, 0x0170, 0x00fd, 0x00dd, 0x0163, 0x00b4,
  0x00ad, 0x02dd, 0x02db, 0x02c7, 0x02d8, 0x00a7, 0x00f7, 0x00b8, 0x00b0, 0x00a8, 0x02d9, 0x0171, 0x0158, 0x0159, 0x25a0, 0x00a0,
];
const toCp852 = new Map(CP852.map((cp, i) => [cp, 0x80 + i]));

function encodeCp852(text) {
  return Uint8Array.from([...text.normalize('NFC')].map((ch) => {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) return cp;
    const b = toCp852.get(cp);
    if (b === undefined) throw new Error(`not in CP852: ${ch}`);
    return b;
  }));
}

async function recordVideo(page, label, hue) {
  const b64 = await page.evaluate(
    async ({ label, hue }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      const draw = (t) => {
        ctx.fillStyle = `hsl(${hue} 45% 30%)`;
        ctx.fillRect(0, 0, 320, 240);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 34px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, 160, 70);
        // A "hand" moving in an arc, so playback is visibly animated.
        const x = 160 + Math.cos(t * 5) * 80;
        const y = 160 + Math.sin(t * 5) * 30;
        ctx.beginPath();
        ctx.arc(x, y, 22, 0, Math.PI * 2);
        ctx.fillStyle = '#f6c9a8';
        ctx.fill();
      };
      draw(0);
      const stream = canvas.captureStream(24);
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 250_000 });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const stopped = new Promise((r) => (rec.onstop = r));
      rec.start();
      const start = performance.now();
      await new Promise((resolve) => {
        const frame = (now) => {
          const t = (now - start) / 1000;
          draw(t);
          if (t < 1.5) requestAnimationFrame(frame);
          else resolve();
        };
        requestAnimationFrame(frame);
      });
      rec.stop();
      await stopped;
      const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { label, hue },
  );
  return Buffer.from(b64, 'base64');
}

async function zip(entries, options = {}) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), options);
  for (const [name, data] of entries) await writer.add(name, new Uint8ArrayReader(new Uint8Array(data)), { level: 0 });
  return Buffer.from(await writer.close());
}

export async function makeFixtures(outDir) {
  await rm(outDir, { recursive: true, force: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<html><body></body></html>');

  const files = [];
  let hue = 10;
  for (const [chapter, words] of Object.entries(CHAPTERS)) {
    for (const word of words) {
      files.push({ chapter, word, data: await recordVideo(page, word.replace(/_/g, ' '), (hue += 47) % 360) });
    }
  }
  await browser.close();

  for (const f of files) {
    const p = join(outDir, 'videos', f.chapter, `${f.word}.webm`);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, f.data);
  }
  await writeFile(join(outDir, 'signs.zip'), await zip(files.map((f) => [`Znaky/${f.chapter}/${f.word}.webm`, f.data])));
  // What OneDrive's Download gives for several selected folders: generic name, chapters at the root.
  await writeFile(
    join(outDir, 'OneDrive_1_11-26-2026.zip'),
    await zip(files.map((f) => [`${f.chapter}/${f.word}.webm`, f.data])),
  );
  await writeFile(
    join(outDir, 'cp852.zip'),
    await zip(
      files.filter((f) => f.chapter === 'Lekce 1').map((f) => [`${f.word}.webm`, f.data]),
      { useUnicodeFileNames: false, encodeText: (text) => encodeCp852(text) },
    ),
  );
  return { outDir, count: files.length };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const out = resolve(process.argv[2] ?? 'tests/e2e/.generated');
  makeFixtures(out).then(({ count }) => console.log(`Wrote ${count} videos and 2 zips to ${out}`));
}
