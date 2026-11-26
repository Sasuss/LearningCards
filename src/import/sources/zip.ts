import { BlobReader, BlobWriter, TextWriter, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js';
import { decodeLegacyFilename } from '../cp852';
import { isJunkPath, mediaKindOf, mimeFor } from '../media';
import { stripExtension } from '../deriveTitle';
import { BACKUP_MANIFEST_NAME, DECK_MANIFEST_NAME, type DeckManifest, type ImportItem, type ScannedSource } from '../types';

/**
 * OneDrive and SharePoint name multi-item downloads like "OneDrive_1_11-26-2026.zip".
 * Such a name says nothing about the content, so it isn't used as a deck or group name.
 */
export function isGenericArchiveName(base: string): boolean {
  return /^OneDrive[_\s-]*\d*[_\s-]*[\d.\s_-]*$/i.test(base.trim());
}

export function isZipFile(file: File): boolean {
  return /\.zip$/i.test(file.name) || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
}

export function openZip(file: Blob): ZipReader<Blob> {
  return new ZipReader(new BlobReader(file), {
    // Names without the UTF-8 flag: try UTF-8, then CP852 (see cp852.ts).
    filenameEncoding: 'cp852',
    decodeText: (value, _encoding, type) => (type === 'filename' ? decodeLegacyFilename(value) : undefined),
  });
}

const isFile = (e: Entry): e is FileEntry => !e.directory;

export async function scanZip(file: File): Promise<ScannedSource> {
  const reader = openZip(file);
  const entries = (await reader.getEntries()).filter(isFile);
  const items: ImportItem[] = [];
  const skipped: string[] = [];
  let manifest: DeckManifest | undefined;
  let isBackup = false;

  for (const entry of entries) {
    const path = entry.filename.replace(/\\/g, '/');
    const name = path.split('/').pop() ?? path;
    if (name === BACKUP_MANIFEST_NAME) isBackup = true;
    if (name === DECK_MANIFEST_NAME) {
      try {
        const parsed = JSON.parse(await entry.getData(new TextWriter())) as DeckManifest;
        if (parsed?.format === 'learning-cards-deck') manifest = parsed;
      } catch {
        /* ignore a broken manifest, fall back to file names */
      }
      continue;
    }
    if (isJunkPath(path)) continue;
    if (!mediaKindOf(path)) {
      skipped.push(path);
      continue;
    }
    const mimeType = mimeFor(path);
    items.push({
      path,
      size: entry.uncompressedSize,
      mimeType,
      getBlob: (onProgress) =>
        entry.getData(new BlobWriter(mimeType), {
          onprogress: onProgress ? (loaded) => onProgress(loaded) : undefined,
        }),
    });
  }

  const base = stripExtension(file.name);
  const genericName = isGenericArchiveName(base);
  return { source: 'zip', name: genericName ? '' : base, genericName, items, skipped, manifest, isBackup };
}
