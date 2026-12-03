const url = Bun.env.SUPABASE_URL, key = Bun.env.SUPABASE_SECRET_KEY ?? Bun.env.SUPABASE_SERVICE_ROLE_KEY;
const authHeaders = () => ({ apikey: key!, ...(key?.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${key}` }) });
export function configured() { return Boolean(url && key); }
export async function db<T>(table: string, method = 'GET', query = '', body?: unknown): Promise<T> {
  if (!configured()) throw new Error('Configure SUPABASE_URL e SUPABASE_SECRET_KEY');
  const response = await fetch(`${url}/rest/v1/${table}${query}`, { method, headers: { ...authHeaders(), 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${text}`);
  return text ? JSON.parse(text) as T : [] as T;
}
export async function store(path: string, bytes: Uint8Array) {
  if (!configured()) throw new Error('Supabase não configurado');
  const response = await fetch(`${url}/storage/v1/object/pdfs/${path}`, { method: 'POST', headers: { ...authHeaders(), 'Content-Type': 'application/pdf', 'x-upsert': 'false' }, body: new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }) });
  if (!response.ok) throw new Error(`Storage ${response.status}: ${await response.text()}`);
}
export async function load(path: string) {
  if (!configured()) throw new Error('Supabase não configurado');
  return fetch(`${url}/storage/v1/object/authenticated/pdfs/${path}`, { headers: authHeaders() });
}
export async function removeFile(path: string) {
  if (!configured()) throw new Error('Supabase não configurado');
  const response = await fetch(`${url}/storage/v1/object/pdfs`, {
    method: 'DELETE',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: [path] }),
  });
  if (!response.ok) throw new Error(`Storage ${response.status}: ${await response.text()}`);
}
