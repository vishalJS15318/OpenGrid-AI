const FORMATTER_CACHE = new Map();

export function createFormatters({ locale = 'en-IN', currency = 'INR' } = {}) {
  const key = locale + '|' + currency;
  if (!FORMATTER_CACHE.has(key)) {
    FORMATTER_CACHE.set(key, {
      number: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
      currency: new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }),
      percent: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
      date: new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
    });
  }
  return FORMATTER_CACHE.get(key);
}

export function formatCell(value, column, format) {
  if (value == null || value === '') return '';
  const number = Number(value);
  switch (column?.type) {
    case 'currency':
      return Number.isFinite(number) ? format.currency.format(number) : String(value);
    case 'number':
      return Number.isFinite(number) ? format.number.format(number) : String(value);
    case 'percent':
      return Number.isFinite(number) ? format.percent.format(number) + '%' : String(value);
    case 'date': {
      const date = new Date(String(value) + 'T00:00:00Z');
      return Number.isNaN(date.getTime()) ? String(value) : format.date.format(date);
    }
    default:
      return String(value);
  }
}

export function downloadBlob(filename, blob, type = 'application/octet-stream') {
  const payload = blob instanceof Blob ? blob : new Blob([blob], { type });
  const url = URL.createObjectURL(payload);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Clipboard writes need a user gesture and HTTPS; fall back to a textarea. */
export async function writeClipboard(text) {
  if (globalThis.navigator?.clipboard?.writeText) {
    try {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to the legacy path
    }
  }
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}
