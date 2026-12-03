import type { Extracted } from './types';

export async function extractPdf(path: string, timeoutMs = 180_000): Promise<Extracted> {
  const child = Bun.spawn([process.execPath, new URL('./extract-worker.ts', import.meta.url).pathname, path], { stdout: 'pipe', stderr: 'pipe' });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
  try {
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    if (timedOut) throw new Error(`Extração excedeu ${timeoutMs} ms`);
    if (code !== 0) throw new Error(stderr.trim() || `Extrator terminou com código ${code}`);
    const result = JSON.parse(stdout) as Extracted;
    if (!Array.isArray(result.pages)) throw new Error('Resposta inválida do extrator');
    return result;
  } finally { clearTimeout(timer); }
}
