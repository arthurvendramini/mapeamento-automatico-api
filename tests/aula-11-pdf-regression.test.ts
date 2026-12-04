import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { extractBuffer } from '../src/engine/mupdf-reader';
import { mapPdf } from '../src/engine/map';

const pdf = Bun.env.MA_AULA11_PDF;

(pdf ? test : test.skip)('aula 11: título em duas faixas e subtópicos antes não reconhecidos', async () => {
  const mapping = mapPdf(await extractBuffer(await readFile(pdf!)));
  const active = mapping.topics.filter(topic => !topic.excluded);
  const expected: [string, number, number, 'topic' | 'subtopic'][] = [
    ['GARANTIAS E PRIVILÉGIOS DO CRÉDITO TRIBUTÁRIO', 3, 3, 'topic'],
    ['Garantias do crédito tributário', 3, 4, 'subtopic'],
    ['Universalidade da cobrança do crédito tributário', 5, 6, 'subtopic'],
    ['Presunção de fraude à execução fiscal', 7, 8, 'subtopic'],
    ['Indisponibilidade de Bens na Execução Fiscal', 9, 9, 'subtopic'],
    ['Prova de quitação dos tributos', 10, 11, 'subtopic'],
    ['Os privilégios ou preferências do crédito tributário', 12, 18, 'subtopic'],
  ];
  expect(active.slice(0, expected.length).map(topic => [topic.title, topic.startPage, topic.endPage, topic.type])).toEqual(expected);
  const parent = active[0];
  for (const subtopic of active.slice(1, expected.length)) expect(subtopic.parentId).toBe(parent.id);
  expect(mapping.topics.some(topic => topic.title === 'TRIBUTÁRIO')).toBe(false);
});
