import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { extractBuffer } from '../src/engine/mupdf-reader';
import { mapPdf } from '../src/engine/map';

const portuguesePdf = Bun.env.MA_PORTUGUESE_AULA04_PDF;
const cloudPdf = Bun.env.MA_CLOUD_AULA00_PDF;

(portuguesePdf ? test : test.skip)('aula 04 de português: transição para transitividade verbal', async () => {
  const mapping = mapPdf(await extractBuffer(await readFile(portuguesePdf!)));
  const participles = mapping.topics.find(topic => topic.title === 'Particípios Abundantes');
  const transitivity = mapping.topics.find(topic => topic.title === 'TRANSITIVIDADE VERBAL');
  expect([participles?.startPage, participles?.endPage]).toEqual([31, 33]);
  expect([transitivity?.startPage, transitivity?.endPage, transitivity?.type]).toEqual([34, 35, 'topic']);
});

(cloudPdf ? test : test.skip)('aula 00 de nuvem: teoria termina antes das questões comentadas', async () => {
  const mapping = mapPdf(await extractBuffer(await readFile(cloudPdf!)));
  const storage = mapping.topics.find(topic => topic.title === 'Armazenamento em Nuvem');
  expect([storage?.startPage, storage?.endPage]).toEqual([17, 19]);
  expect(mapping.topics.some(topic => topic.title.includes('QUESTÕES COMENTADAS'))).toBe(false);
  expect(mapping.topics.filter(topic => !topic.excluded).some(topic => /^(LISTA DE QUESTÕES|GABARITO)/.test(topic.title))).toBe(false);
});
