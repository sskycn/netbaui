// Project-owned adapter. Add your own authentication, error mapping and headers here.
export async function request({ operation, method, path, query, headers, body, signal }) {
  const url = new URL(path, location.origin);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, String(value));
  const multipart = body instanceof FormData;
  const fields = new Headers(headers);
  if (body && !multipart) fields.set('Content-Type', 'application/json');
  const response = await fetch(url, {
    method, signal, headers: fields,
    body: multipart ? body : body ? JSON.stringify(body) : undefined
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
