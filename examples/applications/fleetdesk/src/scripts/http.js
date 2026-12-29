// Project-owned adapter. Add your own authentication, error mapping and headers here.
export async function request({ operation, method, path, query, body, signal }) {
  const url = new URL(path, location.origin);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, String(value));
  const response = await fetch(url, {
    method, signal, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  if (!response.ok) {
    const error = new Error(operation + ' · 请求失败 (' + response.status + ')');
    const problem = await response.json().catch(() => null);
    error.fields = problem?.errors;
    throw error;
  }
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
