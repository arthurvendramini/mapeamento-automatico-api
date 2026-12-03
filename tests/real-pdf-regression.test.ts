import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { extractBuffer } from '../src/engine/mupdf-reader';
import { mapPdf } from '../src/engine/map';

type Fixture = {
  file: string;
  topics: number;
  active: number;
  checks: [title: string, startPage: number, endPage: number, excluded: boolean][];
};

const fixtures = await Bun.file(new URL('./fixtures/reviewed-pdfs.json', import.meta.url)).json() as Fixture[];
const directory = Bun.env.MA_REVIEW_PDF_DIR;

for (const fixture of fixtures) {
  const run = directory ? test : test.skip;
  run(`PDF revisado: ${fixture.file}`, async () => {
    const data = await extractBuffer(await readFile(join(directory!, fixture.file)));
    const mapping = mapPdf(data);
    expect(mapping.topics).toHaveLength(fixture.topics);
    expect(mapping.topics.filter(topic => !topic.excluded)).toHaveLength(fixture.active);
    for (const [title, startPage, endPage, excluded] of fixture.checks) {
      const matches = mapping.topics.filter(topic => topic.title === title);
      expect(matches).toHaveLength(1);
      expect([matches[0].startPage, matches[0].endPage, Boolean(matches[0].excluded)]).toEqual([startPage, endPage, excluded]);
    }
  });
}
