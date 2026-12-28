export function landscape(name, color) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 400" width="720" height="400">' +
    '<rect width="720" height="400" fill="#cfe7fb"/><circle cx="550" cy="92" r="48" fill="#fff3bc"/>' +
    '<path d="M0 240 L180 76 L410 240 L590 120 L720 215 V400 H0Z" fill="#7ca1ad"/>' +
    '<path d="M0 190 Q310 345 720 195 V400 H0Z" fill="' + color + '"/>' +
    '<path d="M130 400 L365 262 L410 262 L345 400" fill="#f1dd9c"/></svg>';
  return new File([svg], name, { type: 'image/svg+xml' });
}
