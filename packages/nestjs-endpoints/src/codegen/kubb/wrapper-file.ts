import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Writes a client's wrapper, `source`, at `outputFile`, unless the file already holds it: a dev
 * server that watches it reloads it only when it changed.
 */
export async function writeWrapper(outputFile: string, source: string): Promise<void> {
  const current = await fs.readFile(outputFile, 'utf8').catch(() => undefined);
  if (current === source) {
    return;
  }
  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  await fs.writeFile(outputFile, source);
}
