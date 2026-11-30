import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Writes `content` at `file` whole: to a file beside it, then renamed over it. A dev server that
 * reads the file as it changes sees what it held before or what it holds after, never a file
 * still being written, which it could keep serving as the module.
 */
export async function writeAtomically(file: string, content: string): Promise<void> {
  const folder = path.dirname(file);
  await fs.mkdir(folder, { recursive: true });
  const written = path.join(folder, `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(written, content);
    await fs.rename(written, file);
  } catch (error) {
    await fs.rm(written, { force: true });
    throw error;
  }
}

/**
 * Writes a client's wrapper, `source`, at `outputFile`, unless the file already holds it: a dev
 * server that watches it reloads it only when it changed.
 */
export async function writeWrapper(outputFile: string, source: string): Promise<void> {
  const current = await fs.readFile(outputFile, 'utf8').catch(() => undefined);
  if (current !== source) {
    await writeAtomically(outputFile, source);
  }
}
