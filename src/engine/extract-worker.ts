import { readFile } from 'node:fs/promises';
import { extractBuffer } from './mupdf-reader';

try {
  const path = process.argv[2];
  if (!path) throw new Error('Caminho do PDF não informado');
  process.stdout.write(JSON.stringify(await extractBuffer(await readFile(path))));
} catch (error) {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
}
