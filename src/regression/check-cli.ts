import { checkBlocking, listCases } from './service';

async function main() {
  const cases = (await listCases()).filter(item => item.reference !== null);
  if (!cases.length) throw new Error('Nenhum PDF com mapeamento ideal aprovado. A suíte não pode passar sem casos.');
  let failures = 0;
  for (const item of cases) {
    const result = await checkBlocking(item.id);
    const count = result.last_result?.differences.length ?? 0;
    console.log(`${result.check_status.toUpperCase()} ${item.document.original_name}${count ? ` — ${count} diferença(s)` : ''}`);
    if (result.check_status !== 'passed') {
      failures++;
      if (result.last_error) console.error(`  ${result.last_error}`);
      for (const difference of result.last_result?.differences ?? []) console.error(`  ${difference.kind}: ${difference.expected?.name ?? difference.actual?.name} (ideal ${difference.expectedIndex ?? '-'}, atual ${difference.actualIndex ?? '-'})`);
    }
  }
  console.log(`${cases.length - failures}/${cases.length} PDF(s) iguais à referência.`);
  if (failures) process.exitCode = 1;
}
main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
