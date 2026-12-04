export const QUESTION_SECTION_WARNING = 'Seção de questões comentadas ignorada';
export const QUESTION_SUBTOPIC_WARNING = 'Subtópico de seção de questões comentadas ignorado';

export function isQuestionSectionTitle(title: string): boolean {
  const normalized = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return /(?:^| )questoes(?: [a-z0-9]+){0,3} comentadas(?: |$)/.test(normalized)
    || /^(?:lista (?:de|das) questoes\b|gabarito\b|questoes (?:complementares|recentes)\b|(?:lista de )?exercicios\b)/.test(normalized);
}

export function isQuestionSubsectionTitle(title: string): boolean {
  const normalized = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return normalized === 'questoes' || normalized.startsWith('questoes ');
}

export function isIgnoredQuestionTopic(warnings: readonly string[]): boolean {
  return warnings.includes(QUESTION_SECTION_WARNING) || warnings.includes(QUESTION_SUBTOPIC_WARNING);
}
