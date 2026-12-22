export async function api<T>(path: string, method = "GET"): Promise<T> {
  const res = await fetch(`/api/${path}`, { method });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}`);
  return body as T;
}
