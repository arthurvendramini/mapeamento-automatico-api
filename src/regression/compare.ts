export type ReferenceTopic = { name: string; type: 'topic' | 'subtopic'; startPage: number; endPage: number };
export type Difference = {
  kind: 'missing' | 'extra' | 'changed';
  expectedIndex?: number;
  actualIndex?: number;
  expected?: ReferenceTopic;
  actual?: ReferenceTopic;
};
export type Comparison = { passed: boolean; expected: ReferenceTopic[]; actual: ReferenceTopic[]; differences: Difference[] };

const identity = (topic: ReferenceTopic) => `${topic.type}\u0000${topic.name}`;

export function validateReference(value: unknown, totalPages: number): ReferenceTopic[] {
  if (!Array.isArray(value)) throw new Error('A referência deve ser uma lista de tópicos');
  if (value.length > 5000) throw new Error('A referência excede 5000 tópicos');
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`Item ${index + 1} inválido`);
    const row = item as Record<string, unknown>;
    const name = typeof row.name === 'string' ? row.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 500 || (row.type !== 'topic' && row.type !== 'subtopic') ||
      !Number.isInteger(row.startPage) || !Number.isInteger(row.endPage) ||
      Number(row.startPage) < 1 || Number(row.endPage) < Number(row.startPage) || Number(row.endPage) > totalPages)
      throw new Error(`Nome, tipo ou páginas inválidos no item ${index + 1}`);
    return { name, type: row.type, startPage: Number(row.startPage), endPage: Number(row.endPage) };
  });
}

export function compareMappings(expected: ReferenceTopic[], actual: ReferenceTopic[]): Comparison {
  const n = expected.length, m = actual.length;
  const lengths = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    lengths[i][j] = identity(expected[i]) === identity(actual[j]) ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
  const differences: Difference[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && identity(expected[i]) === identity(actual[j])) {
      if (expected[i].startPage !== actual[j].startPage || expected[i].endPage !== actual[j].endPage)
        differences.push({ kind: 'changed', expectedIndex: i + 1, actualIndex: j + 1, expected: expected[i], actual: actual[j] });
      i++; j++;
    } else if (i < n && (j === m || lengths[i + 1][j] >= lengths[i][j + 1])) {
      differences.push({ kind: 'missing', expectedIndex: i + 1, expected: expected[i++] });
    } else {
      differences.push({ kind: 'extra', actualIndex: j + 1, actual: actual[j++] });
    }
  }
  const exact = n === m && expected.every((topic, index) => topic.name === actual[index].name && topic.type === actual[index].type && topic.startPage === actual[index].startPage && topic.endPage === actual[index].endPage);
  return { passed: exact, expected, actual, differences };
}
