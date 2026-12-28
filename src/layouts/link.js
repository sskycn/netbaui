// Resolve against the actual document base, but preserve relative link spelling.
export function href(value) {
  if (typeof value !== 'string' || !value.trim() ||
      !['http:', 'https:'].includes(new URL(value, document.baseURI).protocol)) {
    throw new TypeError('Expected a relative or HTTP(S) URL');
  }
  return value;
}

export function link(anchor, item) {
  anchor.setAttribute('href', href(item.href));
  if (item.target === '_blank') {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  }
  return anchor;
}
