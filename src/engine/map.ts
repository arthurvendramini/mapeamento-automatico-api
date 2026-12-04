import type { Box, Diagnostic, Extracted, Mapping, Page, Rect, RGB, Span, Topic } from './types';
import { isQuestionSectionTitle, isQuestionSubsectionTitle, QUESTION_SECTION_WARNING, QUESTION_SUBTOPIC_WARNING } from './question-section';

export const heuristic = {
  purple: [105, 63, 142] as [number, number, number], colorDistance: 100,
  whiteDistance: 55, minWidthRatio: 0.50, maxWidthRatio: 0.94,
  minFontSize: 14, minBoxedFontSize: 12.5, minOverlap: 0.72, marginRatio: 0.04,
  maxStrokeWidth: 4, minConfidence: 0.68, topBand: 0.06, bottomBand: 0.03,
  minRuleTextInset: 1, maxAdjacentBandGap: 3, maxBandAlignmentRatio: .006,
};
export const CONTEXT_ONLY_WARNING = 'Tópico contextual sem conteúdo próprio antes do primeiro subtópico';
const distance = (a: RGB, b: RGB) => a && b ? Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0)) : Infinity;
const area = (r: Rect) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
const overlap = (a: Rect, b: Rect) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
const bold = (s: Span) => /bold|black|heavy|semibold/i.test(s.font) || Boolean(s.flags & 16);
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const comparable = (s: string) => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const darkNeutral = (color: RGB) => Boolean(color && Math.max(...color) <= 125 && Math.max(...color) - Math.min(...color) <= 40);

function tableTitleFrame(page: Page, title: Rect): boolean {
  const width = title[2] - title[0], height = title[3] - title[1];
  const aligned = (r: Rect) => Math.abs(r[0] - title[0]) <= page.width * .015 && Math.abs(r[2] - title[2]) <= page.width * .015;
  const outline = page.boxes.find(box => (darkNeutral(box.stroke) && box.strokeWidth <= 2.5 || darkNeutral(box.fill)) && aligned(box.bbox)
    && Math.abs(box.bbox[1] - title[1]) <= height * .25 && box.bbox[3] >= title[3] - height * .2);
  const thinDark = page.boxes.filter(box => (darkNeutral(box.fill) || darkNeutral(box.stroke)) && box.bbox[3] - box.bbox[1] <= 2.5);
  const horizontalCoverage = (y: number) => {
    const intervals = thinDark.filter(box => Math.abs(box.bbox[1] - y) <= height * .2 && box.bbox[2] > title[0] && box.bbox[0] < title[2])
      .map(box => [Math.max(title[0], box.bbox[0]), Math.min(title[2], box.bbox[2])] as const)
      .sort((a, b) => a[0] - b[0]);
    let covered = 0, left = 0, right = 0, hasInterval = false;
    for (const [start, end] of intervals) {
      if (!hasInterval) { left = start; right = end; hasInterval = true; }
      else if (start > right + page.width * .005) { covered += Math.max(0, right - left); left = start; right = end; }
      else right = Math.max(right, end);
    }
    return hasInterval && covered + Math.max(0, right - left) >= width * .85;
  };
  const top = horizontalCoverage(title[1]);
  const bottom = horizontalCoverage(title[3]);
  const vertical = (x: number) => page.boxes.some(box => (darkNeutral(box.fill) || darkNeutral(box.stroke))
    && box.bbox[2] - box.bbox[0] <= 2.5 && Math.abs(box.bbox[0] - x) <= page.width * .015
    && box.bbox[1] <= title[1] + height * .2 && box.bbox[3] >= title[3] - height * .2);
  const border = Boolean(outline || top && bottom && vertical(title[0]) && vertical(title[2]));
  if (!border) return false;
  const gridBelow = page.boxes.some(box => (darkNeutral(box.fill) || darkNeutral(box.stroke))
    && box.bbox[2] - box.bbox[0] <= 2.5 && box.bbox[0] > title[0] + page.width * .02 && box.bbox[2] < title[2] - page.width * .02
    && box.bbox[1] >= title[3] - 1 && box.bbox[1] < title[3] + page.height * .2 && box.bbox[3] > title[3] + height * .3)
    || [...new Set(thinDark.filter(box => box.bbox[1] > title[3] + 2 && box.bbox[1] < title[3] + page.height * .2)
      .map(box => Math.round(box.bbox[1])))].some(horizontalCoverage);
  const nestedPurple = page.boxes.some(box => box.bbox !== title && distance(box.fill, heuristic.purple) <= heuristic.colorDistance
    && overlap(box.bbox, title) / Math.max(1, Math.min(area(box.bbox), area(title))) >= .9
    && box.bbox.some((value, index) => Math.abs(value - title[index]) > 1.5));
  return gridBelow || Boolean(outline && outline.bbox[3] > title[3] + height * .3) || nestedPurple;
}
function attachedToQuestionHeading(heading: Topic, child: Topic, pages: Page[]): boolean {
  const first = pages[heading.startPage - 1];
  if (heading.startPage === child.startPage) {
    const gap = child.bbox[1] - heading.bbox[3];
    if (gap < -2 || gap > first.height * .06) return false;
    const contentBetween = first.spans.some(s => s.bbox[1] >= heading.bbox[3] - 1 && s.bbox[3] <= child.bbox[1] + 1 && clean(s.text).length > 2)
      || (first.images ?? []).some(r => r[1] >= heading.bbox[3] - 1 && r[3] <= child.bbox[1] + 1);
    return !contentBetween;
  }
  if (child.startPage !== heading.startPage + 1) return false;
  const second = pages[child.startPage - 1];
  if (heading.bbox[3] < first.height * .85 || child.bbox[1] > second.height * .15) return false;
  const contentAfter = first.spans.some(s => s.bbox[1] >= heading.bbox[3] - 1 && s.bbox[1] < first.height * .94 && clean(s.text).length > 2)
    || (first.images ?? []).some(r => r[1] >= heading.bbox[3] - 1 && r[1] < first.height * .94);
  const contentBefore = second.spans.some(s => s.bbox[3] <= child.bbox[1] + 1 && s.bbox[1] >= second.height * heuristic.topBand && clean(s.text).length > 2)
    || (second.images ?? []).some(r => r[3] <= child.bbox[1] + 1 && r[1] >= second.height * heuristic.topBand);
  return !contentAfter && !contentBefore;
}
function videoPreview(page: Page, current: Rect): boolean {
  const next = page.boxes.filter(b => b.bbox[1] > current[3] + 3 && b.bbox[2] - b.bbox[0] >= page.width * heuristic.minWidthRatio && distance(b.fill, heuristic.purple) <= heuristic.colorDistance).sort((a, b) => a.bbox[1] - b.bbox[1])[0];
  if (!next) return false;
  const between = page.spans.filter(s => s.bbox[1] > current[3] + 3 && s.bbox[3] < next.bbox[1] - 3);
  const instructions = between.map(s => clean(s.text)).filter(s => s.length >= 20);
  const icons = between.filter(s => clean(s.text).length <= 3 && s.size >= 18);
  return instructions.length >= 2 && icons.length >= 2 && new Set(instructions).size === 1;
}
function titleText(spans: Span[]): string {
  const lines: Span[][] = [];
  for (const span of [...spans].sort((a, b) => (a.bbox[1] + a.bbox[3]) - (b.bbox[1] + b.bbox[3]) || a.bbox[0] - b.bbox[0])) {
    const center = (span.bbox[1] + span.bbox[3]) / 2;
    const line = lines.find(group => Math.abs((group[0].bbox[1] + group[0].bbox[3]) / 2 - center) <= 8);
    if (line) line.push(span); else lines.push([span]);
  }
  return clean(lines.map(line => {
    line.sort((a, b) => a.bbox[0] - b.bbox[0]);
    return line.reduce((result, span, i) => result + (i && span.bbox[0] - line[i - 1].bbox[2] > 1.5 ? ' ' : '') + span.text, '');
  }).join(' '));
}

export function classify(page: Page): { candidates: Topic[]; diagnostics: Diagnostic[] } {
  const candidates: Topic[] = [], diagnostics: Diagnostic[] = [];
  for (const box of page.boxes) {
    const r = box.bbox, width = (r[2] - r[0]) / page.width;
    if (width < heuristic.minWidthRatio || width > heuristic.maxWidthRatio || r[3] - r[1] > page.height * .18 || r[3] <= r[1]) continue;
    const spans = page.spans.filter(s => area(s.bbox) > 0 && overlap(s.bbox, r) / area(s.bbox) >= heuristic.minOverlap)
      .sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
    if (!spans.length) continue;
    const text = titleText(spans);
    const fillPurple = distance(box.fill, heuristic.purple) <= heuristic.colorDistance;
    const borderPurple = distance(box.stroke, heuristic.purple) <= heuristic.colorDistance;
    const whiteText = spans.every(s => distance(s.color, [255, 255, 255]) <= heuristic.whiteDistance);
    const purpleText = spans.every(s => distance(s.color, heuristic.purple) <= heuristic.colorDistance);
    const isBold = spans.every(bold);
    const centered = spans.every(s => s.bbox[0] >= r[0] - 4 && s.bbox[2] <= r[2] + 4);
    const inBody = r[1] >= page.height * heuristic.topBand && r[3] <= page.height * (1 - heuristic.bottomBand);
    const topic = fillPurple && whiteText;
    const subtopic = !fillPurple && borderPurple && purpleText && box.strokeWidth <= heuristic.maxStrokeWidth;
    const mixedCaps = topic && isBold && spans.every(s => s.size >= 11.5) && spans.some(s => s.size >= heuristic.minFontSize);
    const fontOk = spans.every(s => s.size >= heuristic.minBoxedFontSize) || mixedCaps;
    const score = [topic || subtopic, isBold, fontOk, centered, inBody, width >= .68].filter(Boolean).length / 6;
    const reasons = [topic ? 'preenchimento roxo e texto branco' : subtopic ? 'borda e texto roxos' : 'cores sem padrão de título', isBold ? 'fonte em negrito' : 'fonte sem negrito', inBody ? 'área de conteúdo' : 'margem superior/inferior'];
    const preview = topic && videoPreview(page, r);
    const tableHeader = topic && tableTitleFrame(page, r);
    const classification = (topic || subtopic) && fontOk && inBody && centered && !preview && !tableHeader ? (topic ? 'topic' : 'subtopic') : 'discarded';
    if (preview) reasons.push('caixa seguida apenas por chamadas de vídeo repetidas antes do próximo título');
    if (tableHeader) reasons.push('caixa roxa dentro de título de tabela com contorno escuro e estrutura tabular');
    if (classification === 'discarded' && borderPurple && !fillPurple) {
      const heading = spans.filter(s => s.size >= heuristic.minFontSize && distance(s.color, heuristic.purple) <= heuristic.colorDistance && s.bbox[1] <= r[1] + 32);
      if (heading.length && spans.some(s => s.bbox[1] > Math.max(...heading.map(h => h.bbox[3])) + 2)) {
        const headingText = titleText(heading);
        diagnostics.push({ page: page.number, bbox: r, text: headingText, classification: 'subtopic', reasons: ['título roxo destacado no topo de uma caixa com borda roxa', 'caixa também contém texto explicativo'], fill: box.fill, stroke: box.stroke, confidence: .72 });
        candidates.push({ id: crypto.randomUUID(), parentId: null, title: headingText, name: headingText, type: 'subtopic', startPage: page.number, endPage: page.number, order: 0, bbox: r, confidence: .72, needsReview: true, warnings: ['Título dentro de caixa de conteúdo; confirme a classificação'], source: 'automatic', reviewed: false });
        continue;
      }
    }
    diagnostics.push({ page: page.number, bbox: r, text, classification, reasons, fill: box.fill, stroke: box.stroke, confidence: score });
    if (classification === 'discarded') continue;
    candidates.push({ id: crypto.randomUUID(), parentId: null, title: text, name: text, type: classification, startPage: page.number, endPage: page.number, order: 0, bbox: r, confidence: score, needsReview: score < heuristic.minConfidence || !isBold, warnings: isBold ? [] : ['Peso da fonte não verificável; título reconhecido pela caixa e cor'], source: 'automatic', reviewed: false });
  }
  const rules = page.boxes.filter(box => {
    const r = box.bbox;
    const thickness = Math.max(r[3] - r[1], box.strokeWidth);
    return (r[2] - r[0]) / page.width >= heuristic.minWidthRatio && thickness <= 2 && thickness > 0
      && r[1] >= page.height * heuristic.topBand && r[1] <= page.height * (1 - heuristic.bottomBand);
  }).sort((a, b) => a.bbox[1] - b.bbox[1]);
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i], r = rule.bbox, next = rules.slice(i + 1).find(b => b.bbox[1] - r[1] > 3);
    const paired = next && next.bbox[1] - r[1] <= 62 && Math.abs(next.bbox[0] - r[0]) <= 3 && Math.abs(next.bbox[2] - r[2]) <= 3 && distance(next.fill ?? next.stroke, rule.fill ?? rule.stroke) <= 28;
    const sides = paired && page.boxes.filter(b => b.bbox[2] - b.bbox[0] <= 3 && b.bbox[1] <= r[1] + 3 && b.bbox[3] >= next.bbox[1] - 3 && (Math.abs(b.bbox[0] - r[0]) <= 3 || Math.abs(b.bbox[0] - r[2]) <= 3)).length >= 2;
    if ((r[2] - r[0]) / page.width < .72 && !sides) continue;
    const bottom = Math.min(r[1] + 62, next?.bbox[1] ?? Infinity);
    const innerSpans = page.spans.filter(s => s.bbox[1] >= r[3] + heuristic.minRuleTextInset && s.bbox[3] <= bottom - 2
      && s.bbox[0] >= r[0] - 4 && s.bbox[2] <= r[2] + 4);
    const purpleLength = innerSpans.filter(s => distance(s.color, heuristic.purple) <= heuristic.colorDistance)
      .reduce((sum, s) => sum + clean(s.text).length, 0);
    const otherLength = innerSpans.filter(s => distance(s.color, heuristic.purple) > heuristic.colorDistance)
      .reduce((sum, s) => sum + clean(s.text).length, 0);
    if (otherLength >= Math.max(5, purpleLength * .4)) {
      diagnostics.push({ page: page.number, bbox: [r[0], r[1], r[2], bottom], text: titleText(innerSpans), classification: 'discarded',
        reasons: ['caixa com texto e símbolos de cores mistas; conteúdo explicativo ou fórmula'], fill: rule.fill, stroke: rule.stroke, confidence: .2 });
      continue;
    }
    const spans = page.spans.filter(s => s.size >= heuristic.minBoxedFontSize && distance(s.color, heuristic.purple) <= heuristic.colorDistance && s.bbox[1] >= r[3] + heuristic.minRuleTextInset && s.bbox[3] <= bottom - 2 && s.bbox[0] >= r[0] - 4 && s.bbox[2] <= r[2] + 4);
    if (!spans.length) continue;
    const lines: Span[][] = [];
    for (const span of [...spans].sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])) {
      const line = lines.find(group => Math.abs(group[0].bbox[1] - span.bbox[1]) <= 8);
      if (line) line.push(span); else lines.push([span]);
    }
    // As duas linhas delimitam uma única caixa visual, mesmo quando o título quebra de linha.
    const groups: Span[][] = [lines.flat()];
    for (const group of groups) {
      const text = titleText(group);
      if (text.length < 3 || candidates.some(c => c.title === text && Math.abs(c.bbox[1] - r[1]) < 10)) continue;
      const bbox: Rect = [r[0], Math.min(r[1], Math.min(...group.map(s => s.bbox[1])) - 4), r[2], Math.max(...group.map(s => s.bbox[3])) + 4];
      const confidence = paired ? .83 : .45;
      const reasons = ['texto roxo em tamanho de título', 'linha horizontal larga acima do texto', paired ? 'linha inferior correspondente presente' : 'sem linha inferior correspondente; requer revisão', sides ? 'bordas laterais presentes' : 'borda lateral não verificada'];
      diagnostics.push({ page: page.number, bbox, text, classification: paired ? 'subtopic' : 'review', reasons, fill: rule.fill, stroke: rule.stroke, confidence });
      if (paired) candidates.push({ id: crypto.randomUUID(), parentId: null, title: text, name: text, type: 'subtopic', startPage: page.number, endPage: page.number, order: 0, bbox, confidence, needsReview: false, warnings: [], source: 'automatic', reviewed: false });
    }
  }
  for (const span of page.spans) {
    if (span.size < heuristic.minFontSize || distance(span.color, heuristic.purple) > heuristic.colorDistance || clean(span.text).length < 8) continue;
    if (candidates.some(c => overlap(span.bbox, c.bbox) / Math.max(area(span.bbox), 1) >= .7)) continue;
    diagnostics.push({ page: page.number, bbox: span.bbox, text: clean(span.text), classification: 'review', reasons: ['texto com aparência de título sem caixa ou linha associada; não classificado automaticamente'], fill: null, stroke: null, confidence: .35 });
  }
  const merged: Topic[] = [];
  let previousBox: Rect | undefined;
  for (const candidate of [...candidates].sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])) {
    const previous = merged.at(-1);
    const gap = previousBox ? candidate.bbox[1] - previousBox[3] : Infinity;
    const aligned = previousBox && Math.abs(candidate.bbox[0] - previousBox[0]) <= page.width * heuristic.maxBandAlignmentRatio
      && Math.abs(candidate.bbox[2] - previousBox[2]) <= page.width * heuristic.maxBandAlignmentRatio;
    const sameFill = previousBox && [previousBox, candidate.bbox].every(rect => page.boxes.some(box => box.bbox.every((value, i) => Math.abs(value - rect[i]) < 1)
      && distance(box.fill, heuristic.purple) <= heuristic.colorDistance));
    if (previous?.type === 'topic' && candidate.type === 'topic' && gap >= -heuristic.maxAdjacentBandGap && gap <= heuristic.maxAdjacentBandGap && aligned && sameFill) {
      const firstDiagnostic = diagnostics.find(d => d.page === page.number && d.text === previous.title && d.classification === 'topic');
      const secondDiagnostic = diagnostics.find(d => d.page === page.number && d.text === candidate.title && d.classification === 'topic');
      previous.title = clean(`${previous.title} ${candidate.title}`);
      previous.name = previous.title;
      previous.bbox = [Math.min(previous.bbox[0], candidate.bbox[0]), previous.bbox[1], Math.max(previous.bbox[2], candidate.bbox[2]), candidate.bbox[3]];
      previous.confidence = Math.min(previous.confidence, candidate.confidence);
      previous.needsReview ||= candidate.needsReview;
      if (firstDiagnostic) { firstDiagnostic.text = previous.title; firstDiagnostic.bbox = previous.bbox; firstDiagnostic.reasons.push('faixas roxas contíguas compõem título em múltiplas linhas'); }
      if (secondDiagnostic) { secondDiagnostic.classification = 'discarded'; secondDiagnostic.reasons.push('linha incorporada ao título anterior'); }
    } else merged.push(candidate);
    previousBox = candidate.bbox;
  }
  const unique: Topic[] = [];
  for (const candidate of merged) {
    const duplicate = unique.some(existing => existing.type === candidate.type && comparable(existing.title) === comparable(candidate.title)
      && overlap(existing.bbox, candidate.bbox) / Math.max(1, Math.min(area(existing.bbox), area(candidate.bbox))) >= .9);
    if (!duplicate) { unique.push(candidate); continue; }
    const diagnostic = diagnostics.find(item => item.page === page.number && item.text === candidate.title
      && item.bbox.every((value, index) => value === candidate.bbox[index]));
    if (diagnostic) { diagnostic.classification = 'discarded'; diagnostic.reasons.push('mesmo título já identificado em caixa sobreposta'); }
  }
  return { candidates: unique, diagnostics };
}

function endAt(next: Pick<Topic, 'startPage' | 'bbox' | 'title'> | undefined, pages: Page[], fallback: number): { page: number; certain: boolean } {
  if (!next) return { page: fallback, certain: false };
  const page = pages[next.startPage - 1];
  const nextTitle = comparable(next.title);
  const beforeText = page.spans.some(s => s.bbox[1] >= page.height * heuristic.topBand && s.bbox[3] < next.bbox[1] - 3 && s.bbox[3] <= page.height * (1 - heuristic.bottomBand) && clean(s.text).length > 2 && !(s.size >= heuristic.minFontSize + 3 && comparable(s.text).includes(nextTitle)));
  const beforeImage = (page.images ?? []).some(r => r[0] >= 0 && r[2] <= page.width && r[1] >= page.height * heuristic.topBand && r[3] < next.bbox[1] - 3 && r[2] - r[0] >= page.width * .15 && r[3] - r[1] >= page.height * .05);
  const before = beforeText || beforeImage;
  return { page: Math.max(1, next.startPage - (before ? 0 : 1)), certain: true };
}

export function mapPdf(data: Extracted): Mapping {
  const diagnostics: Diagnostic[] = [], warnings: string[] = [], topics: Topic[] = [];
  for (const page of data.pages) { const result = classify(page); topics.push(...result.candidates); diagnostics.push(...result.diagnostics); }
  const unboxed = diagnostics.filter(d => d.classification === 'review').length;
  if (unboxed) warnings.push(`${unboxed} textos com aparência de título sem caixa ou linha exigem revisão no diagnóstico`);
  topics.sort((a, b) => a.startPage - b.startPage || a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  let parent: Topic | undefined, questionHeading: Topic | undefined, attachedQuestionChild = false;
  for (let i = 0; i < topics.length; i++) {
    const topic = topics[i]; topic.order = i;
    const ownSection = isQuestionSectionTitle(topic.title);
    let attached = false, questionChild = false;
    if (topic.type === 'topic') {
      if (ownSection) { questionHeading = topic; attachedQuestionChild = false; }
      else { parent = topic; questionHeading = undefined; }
    } else {
      attached = Boolean(questionHeading && !attachedQuestionChild && attachedToQuestionHeading(questionHeading, topic, data.pages));
      questionChild = Boolean(questionHeading && (attached || isQuestionSubsectionTitle(topic.title)));
      if (questionChild && questionHeading) {
        attachedQuestionChild = true;
        topic.parentId = questionHeading.id;
        topic.name = `${questionHeading.title} : ${topic.title}`;
      } else if (parent) {
        topic.parentId = parent.id;
        topic.name = `${parent.title} : ${topic.title}`;
        if (questionHeading) {
          topic.warnings.push('Subtópico associado ao tópico anterior após seção de questões comentadas');
        }
        questionHeading = undefined;
      } else {
        topic.needsReview = true;
        topic.warnings.push('Subtópico sem tópico anterior');
        warnings.push(`Subtópico sem pai: ${topic.title}`);
      }
    }
    if (ownSection || questionChild) {
      topic.excluded = true;
      const reason = ownSection ? QUESTION_SECTION_WARNING : QUESTION_SUBTOPIC_WARNING;
      topic.warnings.push(reason);
      const diagnostic = diagnostics.find(d => d.page === topic.startPage && d.text === topic.title && d.bbox.every((value, index) => value === topic.bbox[index]));
      if (diagnostic) { diagnostic.classification = 'discarded'; diagnostic.reasons.push(reason); }
    }
  }
  const lastTitlePage = topics.at(-1)?.startPage ?? 1;
  const boundary = data.pages.filter(p => p.number >= lastTitlePage).flatMap(p => p.spans.filter(s => /(?:^|\s)(questões(?: comentadas)?|lista de questões|gabarito|exercícios|apêndice)(?:\s|$)/i.test(clean(s.text)) && s.size >= heuristic.minFontSize).map(s => ({ page: p.number, bbox: s.bbox })))[0];
  const visualQuestionBoundaries = diagnostics.filter(d => d.classification === 'discarded'
    && isQuestionSectionTitle(d.text.replace(/\b([A-Z])\s+([A-Z]{3,})\b/g, '$1$2'))
    && distance(d.fill, heuristic.purple) <= heuristic.colorDistance
    && !topics.some(t => t.startPage === d.page && comparable(t.title) === comparable(d.text)))
    .map(d => ({ startPage: d.page, bbox: d.bbox, title: d.text }));
  const fallback = boundary ? boundary.page : data.pages.length;
  for (let i = 0; i < topics.length; i++) {
    const topic = topics[i];
    const firstChild = topic.type === 'topic' ? topics.slice(i + 1).find(t => t.parentId === topic.id) : undefined;
    const next = topics.slice(i + 1).find(t => topic.type === 'topic' ? t.type === 'topic' : t.type === 'topic' || t.parentId === topic.parentId);
    const visualBoundary = visualQuestionBoundaries.find(b => b.startPage > topic.startPage && (!next || b.startPage <= next.startPage));
    const limit = firstChild ? { page: firstChild.startPage, certain: true } : visualBoundary ? endAt(visualBoundary, data.pages, fallback) : next ? endAt(next, data.pages, fallback) : boundary && boundary.page >= topic.startPage ? { page: boundary.page, certain: true } : { page: fallback, certain: false };
    topic.endPage = Math.max(topic.startPage, Math.min(data.pages.length, limit.page));
    if (!limit.certain) { topic.needsReview = true; topic.warnings.push('Fim da seção não confirmado'); }
  }
  for (const topic of topics.filter(t => t.type === 'topic')) {
    const firstChild = topics.find(t => t.parentId === topic.id);
    if (!firstChild || firstChild.startPage !== topic.startPage) continue;
    const gap = firstChild.bbox[1] - topic.bbox[3];
    if (gap < -2 || gap > 20) continue;
    const page = data.pages[topic.startPage - 1];
    const hasContent = page.spans.some(s => s.bbox[1] >= topic.bbox[3] && s.bbox[3] <= firstChild.bbox[1] && clean(s.text).length > 2)
      || (page.images ?? []).some(r => r[1] >= topic.bbox[3] && r[3] <= firstChild.bbox[1]);
    if (!hasContent) { topic.excluded = true; topic.warnings.push(CONTEXT_ONLY_WARNING); }
  }
  return { totalPages: data.pages.length, topics, warnings, diagnostics };
}
