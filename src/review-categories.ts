export const reviewCategories = [
  { code: 'video_preview', label: 'Chamada para vídeo', message: 'Bloco de chamada para vídeo identificado como conteúdo.' },
  { code: 'false_subtopic', label: 'Não é subtópico', message: 'Título sem a caixa delimitadora de subtópico.' },
  { code: 'wrong_end_page', label: 'Página final incorreta', message: 'A página final do conteúdo está incorreta.' },
  { code: 'wrong_start_page', label: 'Página inicial incorreta', message: 'A página inicial do conteúdo está incorreta.' },
  { code: 'wrong_title', label: 'Título incorreto', message: 'O texto do título está incorreto.' },
  { code: 'wrong_parent', label: 'Tópico pai incorreto', message: 'O subtópico foi associado ao tópico pai errado.' },
  { code: 'parser_miss', label: 'Não reconhecido pelo parser', message: 'Conteúdo presente no PDF não identificado automaticamente pelo parser.' },
  { code: 'other', label: 'Outro erro', message: '' },
] as const;

export type ReviewCategory = (typeof reviewCategories)[number]['code'];
