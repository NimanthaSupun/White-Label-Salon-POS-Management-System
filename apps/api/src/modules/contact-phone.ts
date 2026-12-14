export function normalizeContactPhone(phone: string) {
  if (!/^\+?[0-9 ().-]+$/.test(phone)) return null;
  const compact = phone.replace(/[ ().-]/g, '');
  const local = /^(?:0|94)?([1-9]\d{8})$/.exec(compact);
  if (local) return `+94${local[1]}`;
  const international = compact.replace(/^00/, '+');
  if (international.startsWith('+94')) {
    return /^\+94[1-9]\d{8}$/.test(international) ? international : null;
  }
  return /^\+[1-9]\d{6,14}$/.test(international) ? international : null;
}
