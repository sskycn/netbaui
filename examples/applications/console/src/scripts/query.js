// Only carry known list fields into the related documents.
const params = new URLSearchParams(location.search);
export const id = params.get('id');
export const state = ['online', 'offline'].includes(params.get('state')) ? params.get('state') : '';
export const sort = ['asc', 'desc'].includes(params.get('sort')) ? params.get('sort') : '';
export const search = (params.get('q') || '').trim().slice(0, 64);
const requested = Number(params.get('page'));
export const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;

export function url(file, changes = {}) {
  const query = new URLSearchParams();
  const fields = { state, q: search, sort, page, ...changes };
  for (const [key, value] of Object.entries(fields)) {
    if (value && !(key === 'page' && value === 1)) query.set(key, value);
  }
  return file + '.html' + (query.size ? '?' + query : '');
}
