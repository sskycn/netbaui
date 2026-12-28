import { posix, relative, sep } from 'node:path';

// Convert native relative names once, at the filesystem boundary. A backslash
// in a POSIX filename is data and must survive as an encoded URL character.
export function logical(name, separator = sep) {
  return separator === '/' ? name : name.split(separator).join('/');
}

export function logicalRelative(root, file) {
  return logical(relative(root, file));
}

// Logical paths are rooted at the output directory, independent of cwd/drive.
// Callers append any original query string and fragment after encoding.
export function resourceURL(from, to, base = '') {
  const path = base ? base + to : posix.relative(posix.dirname('/' + from), '/' + to);
  return path.split('/').map(encodeURIComponent).join('/');
}

export function modulePath(from, to) {
  const path = resourceURL(from, to);
  return path.startsWith('../') ? path : './' + path;
}
