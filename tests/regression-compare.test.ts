import { expect, test } from 'bun:test';
import { compareMappings, validateReference, type ReferenceTopic } from '../src/regression/compare';

const topic = (name: string, startPage: number, endPage = startPage, type: ReferenceTopic['type'] = 'topic'): ReferenceTopic =>
  ({ name, type, startPage, endPage });

test('aprova apenas quando nome, tipo, páginas e ordem são idênticos', () => {
  const ideal = [topic('Atos', 3, 8), topic('Atos : Conceito', 3, 5, 'subtopic')];
  expect(compareMappings(ideal, ideal.map(item => ({ ...item }))).passed).toBe(true);
  expect(compareMappings(ideal, [...ideal].reverse()).passed).toBe(false);
  expect(compareMappings(ideal, [ideal[0], { ...ideal[1], type: 'topic' }]).passed).toBe(false);
});

test('mostra páginas divergentes sem perder a associação do título', () => {
  const result = compareMappings([topic('Atos', 3, 8)], [topic('Atos', 3, 9)]);
  expect(result.differences).toEqual([{ kind: 'changed', expectedIndex: 1, actualIndex: 1, expected: topic('Atos', 3, 8), actual: topic('Atos', 3, 9) }]);
});

test('mostra títulos faltantes e extras com títulos repetidos', () => {
  const result = compareMappings([topic('Conceito', 2), topic('Conceito', 4), topic('Final', 6)],
    [topic('Conceito', 2), topic('Extra', 3), topic('Conceito', 4)]);
  expect(result.passed).toBe(false);
  expect(result.differences.map(item => [item.kind, item.expectedIndex, item.actualIndex])).toEqual([
    ['extra', undefined, 2], ['missing', 3, undefined],
  ]);
});

test('normaliza espaços e rejeita páginas fora do PDF', () => {
  expect(validateReference([{ name: '  Atos   Administrativos ', type: 'topic', startPage: 1, endPage: 2 }], 2))
    .toEqual([topic('Atos Administrativos', 1, 2)]);
  expect(() => validateReference([topic('Atos', 1, 3)], 2)).toThrow();
  expect(() => validateReference([{ ...topic('Atos', 1), startPage: 1.5 }], 2)).toThrow();
});
