import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { extractBuffer } from '../src/engine/mupdf-reader';
import { mapPdf } from '../src/engine/map';

const pdf = Bun.env.MA_PERCENTAGE_PDF;

(pdf ? test : test.skip)('porcentagem: fórmulas não interrompem aumento e desconto percentual', async () => {
  const mapping = mapPdf(await extractBuffer(await readFile(pdf!)));
  const section = mapping.topics.filter(topic => topic.startPage >= 32 && topic.startPage <= 37);
  expect(section.map(topic => [topic.title, topic.startPage, topic.endPage])).toEqual([
    ['Aumentos e Descontos Percentuais', 32, 32],
    ['Aumento Percentual', 32, 34],
    ['Desconto Percentual', 34, 37],
    ['Variação Percentual', 37, 43],
  ]);
  expect(mapping.diagnostics.some(item => item.page === 35 && item.classification === 'discarded'
    && item.reasons.some(reason => reason.includes('fórmula')))).toBe(true);
});
