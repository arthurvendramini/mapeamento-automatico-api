# Mapeamento automático de PDFs

MVP local para mapear tópicos e subtópicos de PDFs do Estratégia. Backend Bun/TypeScript com extrator MuPDF.js; frontend Vue em `../ma-front`. Banco PostgreSQL e arquivos PDF ficam no Supabase.

## Instalação

Pré-requisitos: Bun 1.4+ e projeto Supabase de desenvolvimento.

```sh
bun install
cp .env.example .env
```

Aplique os arquivos de `supabase/migrations/` em ordem de versão no projeto de desenvolvimento pelo SQL Editor ou CLI. A migration cria tabelas, funções atômicas e o bucket privado `pdfs`. Não aplique em produção sem revisão. Em `../ma-front`, rode `bun install`.

Inicie a API com `bun run dev` e o frontend com `bun run dev` em sua pasta. Abra `http://localhost:5173`.

## Configuração

`SUPABASE_URL` e `SUPABASE_SECRET_KEY` são obrigatórias apenas no backend. Nunca coloque a chave no frontend. `PORT` (3000), `HOST` (restrito a `127.0.0.1`), `MAX_PDF_MB` (50), `EXTRACTION_TIMEOUT_MS` (180000) e `MAX_CONCURRENT_PROCESSINGS` (1) são opcionais. A API é local porque este MVP não possui autenticação.

## API

```sh
curl -F file=@aula.pdf http://127.0.0.1:3000/api/documents
curl http://127.0.0.1:3000/api/documents
curl http://127.0.0.1:3000/api/processings/UUID/topics
curl http://127.0.0.1:3000/api/processings/UUID/export
```

Outras rotas: `GET /api/documents/:id`, `GET /api/documents/:id/file`, `DELETE /api/documents/:id`, `POST /api/documents/:id/process`, `GET /api/processings/:id`, `GET /api/processings/:id/diagnostics`, `GET /api/review-categories`, `PUT /api/topics/:id/review`, `PATCH /api/topics/:id`, `POST /api/processings/:id/topics`, `DELETE /api/topics/:id`. A exportação contém `document: {name,totalPages}` e `topics: [{name,type,startPage,endPage}]` e omite os falsos positivos marcados como excluídos.

`GET /api/documents` inclui `review: {total, reviewed}` para o processamento mais recente concluído de cada PDF. Uma avaliação certa ou errada conta como revisada; `review` é `null` enquanto o processamento não estiver concluído. A interface só mostra `Revisado` quando `total > 0` e `reviewed === total`.

Títulos identificados visualmente que contenham variações de “Questões Comentadas”, inclusive títulos de apoio, são ignorados. O subtópico imediatamente ligado à caixa de questões também é ignorado se não houver conteúdo entre os títulos, inclusive quando a caixa termina no rodapé útil de uma página e o subtópico começa no topo da seguinte. Um subtópico posterior continua sob o último tópico principal válido, mesmo quando há uma caixa de questões entre eles. Tópicos principais sem conteúdo próprio antes do primeiro subtópico também ficam fora da exportação. Os itens ignorados permanecem no banco e no diagnóstico com o motivo do descarte, mas não aparecem na lista de revisão, na contagem nem no JSON exportado. A caixa de questões ainda pode delimitar o intervalo do conteúdo anterior.

O upload múltiplo da interface envia um `POST /api/documents` por arquivo, com até três envios simultâneos; o backend processa cada PDF conforme `MAX_CONCURRENT_PROCESSINGS` e carrega o arquivo do Storage quando chegar sua vez. Para avaliar um tópico, envie `PUT /api/topics/:id/review` com `{"status":"correct"}` ou `{"status":"incorrect","category":"wrong_end_page","errorNote":"Deveria terminar na página 14"}`. Consulte as categorias em `GET /api/review-categories`: chamada para vídeo, falso subtópico, página inicial/final, título, tópico pai ou outro erro. `errorNote` é opcional para categorias conhecidas, pois uma descrição padrão é gravada automaticamente; para `other`, o texto livre é obrigatório. O banco guarda categoria, descrição original, status e exclusão na linha do tópico. Marcar um tópico como correto preserva categoria e descrição já registradas como histórico; entradas excluídas continuam fora da exportação na atualização em lote. Marcar chamada para vídeo ou falso subtópico como errado exclui a entrada do JSON exportado, preservando o registro para análise. Excluir um PDF remove o arquivo do Storage e todos os processamentos, tópicos e avaliações associados. Para analisar erros registrados, consulte `select title, full_name, error_category, error_note, excluded from public.ma_topics where error_note is not null;`.

Na tela de revisão, `Adicionar tópico / subtópico` abre um formulário com nome, tipo, páginas e seleção do tópico pai para subtópicos. A API equivalente é `POST /api/processings/:id/topics` com `{"title":"IPTU","type":"subtopic","parent_id":"UUID_DO_TOPICO","start_page":3,"end_page":14}`. O nome do subtópico pode ser informado sozinho ou com o prefixo `Tópico : `; o prefixo é acrescentado apenas uma vez. Um item criado dessa forma entra no mapeamento com `source = 'manual'`, `error_category = 'parser_miss'` e `parser_missed = true`. Esse último indicador permanece mesmo se o conteúdo for posteriormente marcado como correto. A inserção de um tópico não altera intervalos de subtópicos anteriores; sobreposições são sinalizadas para revisão. Para contar falhas de detecção, consulte `select type, count(*) from public.ma_topics where parser_missed group by type;`.

## Algoritmo e diagnóstico

MuPDF.js extrai texto estruturado, desenhos vetoriais e limites de imagens página a página. Um subprocesso Bun executa a extração WASM para permitir timeout e isolamento; ele devolve JSON no stdout e erros no stderr. TypeScript associa spans às caixas. O classificador reconhece caixas roxas com texto branco, caixas com borda roxa e títulos roxos associados a linhas horizontais; caixas estreitas e títulos de 13 pontos são aceitos quando a geometria confirma o padrão. Fontes Type3 podem não declarar negrito e recebem advertência. Textos roxos sem suporte geométrico são sinalizados no diagnóstico para revisão. O motor ordena títulos, constrói a hierarquia e calcula intervalos considerando também imagens antes do próximo título. Cabeçalhos que repetem o título seguinte não prolongam o conteúdo anterior. Quando há subtópicos, a entrada do tópico principal termina na página em que o primeiro subtópico começa; se os títulos são adjacentes e não há conteúdo próprio entre eles, o tópico pai permanece apenas como contexto e é omitido da exportação. Os subtópicos mantêm seus próprios intervalos até o próximo subtópico ou tópico. Assim, um subtópico pode terminar depois da página final da entrada do tópico pai. O próximo título pode compartilhar a página com o conteúdo anterior. As tolerâncias ficam em `src/engine/map.ts`, no objeto `heuristic`. O endpoint `/diagnostics` permite inspecionar caixas, classificação, motivos e coordenadas.

## Testes e novos PDFs

`bun test` executa fixtures sintéticas em `tests/map.test.ts`. `bun run typecheck` verifica a API. No frontend, `bun run build` verifica tipos e compila. Para adicionar um PDF real, guarde-o fora do Git, envie pela interface e compare a exportação com um JSON manual de referência. Cinco PDFs locais de contabilidade foram usados na verificação e permanecem fora do Git. Para repetir essa verificação, configure `MA_REVIEW_PDF_DIR` com a pasta que contém esses arquivos e rode `bun test tests/real-pdf-regression.test.ts`; sem a variável, os casos são ignorados. As avaliações registradas no Supabase cobrem os erros apontados pelo operador, mas não formam uma referência manual completa; precisão, recall e F1 em documentos reais ainda não foram medidos.

## Limitações

O visualizador usa o leitor PDF do navegador e não desenha a caixa detectada sobre a página. O editor usa diálogos simples. O último intervalo é marcado para revisão quando não há limite estrutural claro. Reinicializações marcam processamentos pendentes/em execução como falhos; o operador pode reprocessar. A confiança é uma pontuação heurística, não uma probabilidade estatística.

MuPDF.js usa licença AGPL ou licença comercial. Antes de distribuir a aplicação em ambiente empresarial, confirme qual licença atende ao projeto. Após `bun install`, o Bun gera um novo `bun.lock` com a versão fixada de `mupdf`.
