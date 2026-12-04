import { CONTEXT_ONLY_WARNING } from './map';
import { isIgnoredQuestionTopic } from './question-section';

export function isIgnoredForReview(warnings: readonly string[]): boolean {
  return isIgnoredQuestionTopic(warnings) || warnings.includes(CONTEXT_ONLY_WARNING);
}
