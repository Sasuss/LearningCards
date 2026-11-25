import { isJunkPath, mediaKindOf } from '../media';
import type { ImportItem, ScannedSource } from '../types';
import type { DeckSource } from '../../db/schema';

export interface PathedFile {
  path: string;
  file: File;
}

function fileItem({ path, file }: PathedFile): ImportItem {
  return {
    path,
    size: file.size,
    mimeType: file.type || undefined,
    getBlob: async (onProgress) => {
      onProgress?.(file.size);
      return file;
    },
  };
}

/** Turns a list of files (with relative paths) into a scanned source. */
export function scanFiles(files: PathedFile[], source: DeckSource, name: string): ScannedSource {
  const items: ImportItem[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    const path = f.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (isJunkPath(path)) continue;
    if (mediaKindOf(path, f.file.type)) items.push(fileItem({ path, file: f.file }));
    else skipped.push(path);
  }
  return { source, name, items, skipped };
}

/** Files from <input type="file" webkitdirectory>. */
export function filesFromDirectoryInput(list: FileList): { files: PathedFile[]; name: string } {
  const files = [...list].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
  const first = files[0]?.path.split('/')[0] ?? '';
  return { files, name: first };
}

// --- Drag and drop -------------------------------------------------------

function readAllEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  return new Promise((resolve, reject) => {
    const next = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) resolve(all);
        else {
          all.push(...batch);
          next();
        }
      }, reject);
    next();
  });
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

async function walk(entry: FileSystemEntry, out: PathedFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await entryFile(entry as FileSystemFileEntry);
    out.push({ path: entry.fullPath.replace(/^\/+/, ''), file });
  } else if (entry.isDirectory) {
    for (const child of await readAllEntries(entry as FileSystemDirectoryEntry)) await walk(child, out);
  }
}

export interface DroppedFiles {
  files: PathedFile[];
  /** Name of the single dropped folder, if exactly one folder was dropped. */
  folderName?: string;
}

/** Collects files from a drop event, walking dropped folders. */
export async function filesFromDrop(dt: DataTransfer): Promise<DroppedFiles> {
  const entries = [...dt.items]
    .filter((i) => i.kind === 'file')
    .map((i) => i.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => !!e);

  if (entries.length === 0) {
    return { files: [...dt.files].map((file) => ({ path: file.name, file })) };
  }
  const files: PathedFile[] = [];
  for (const e of entries) await walk(e, files);
  const folderName = entries.length === 1 && entries[0].isDirectory ? entries[0].name : undefined;
  return { files, folderName };
}
