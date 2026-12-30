// Decode once. A failed decode after a successful write is never a reason to replay it.
function failure(kind, message, status, fields, cause) {
  return Object.assign(new Error(message, { cause }), { kind, status, fields });
}

export async function decodeResponse(response, mode = 'auto', operation = '') {
  const { status, ok } = response;
  const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  let data;
  try {
    if (ok && (mode === 'binary' || (mode === 'auto' && mime && !mime.startsWith('text/') && !/[/+]json$/.test(mime)))) {
      const bytes = await response.blob();
      return bytes.size ? bytes : null;
    }
    const text = await response.text();
    if (ok && !mime && mode === 'auto' && text.trim()) {
      try { return JSON.parse(text); } catch { return text; }
    }
    const json = !ok || mode === 'json' || (mode === 'auto' && (!mime || /[/+]json$/.test(mime)));
    data = !text || (json && !text.trim()) ? null : json ? JSON.parse(text) : text;
  } catch (cause) {
    if (cause.name === 'AbortError') throw cause;
    if (ok) throw failure(cause instanceof SyntaxError ? 'parse' : 'network', operation + ' · ' + cause.message, status, undefined, cause);
  }
  if (!ok) throw failure('http', operation + ' · HTTP ' + status, status, data?.errors);
  return data;
}

// The host supplies its transport and URL base. Importing a UI module
// must never select a network implementation on behalf of the project.
export function createRequest(transport, origin) {
  return async function request({ operation, method, path, query, headers, body, signal, responseType }) {
    const url = new URL(path, origin);
    for (const [key, value] of Object.entries(query || {})) {
      if (value != null) for (const entry of Array.isArray(value) ? value : [value]) url.searchParams.append(key, entry);
    }
    const fields = new Headers(headers);
    const json = body != null && !(body instanceof FormData);
    if (json) fields.set('Content-Type', 'application/json');
    const payload = json ? JSON.stringify(body) : body;
    let response;
    try {
      response = await transport(url, { method, signal, headers:fields, body:payload });
    } catch (cause) {
      if (signal?.aborted || cause.name === 'AbortError') throw cause;
      throw failure('network', operation + ' · ' + cause.message, undefined, undefined, cause);
    }
    return decodeResponse(response, responseType, operation);
  };
}
