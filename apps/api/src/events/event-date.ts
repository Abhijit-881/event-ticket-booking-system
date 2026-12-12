import { isISO8601 } from 'class-validator';

export function parseEventDate(value: unknown): number {
  if (
    typeof value !== 'string' ||
    value.trim() !== value ||
    !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) ||
    !isISO8601(value, { strict: true, strictSeparator: true }) ||
    (value.length !== 10 && !/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(value))
  ) {
    return Number.NaN;
  }

  // JavaScript's date parser requires minutes in explicit timezone offsets.
  const dateTime = value.replace(/(T.*[+-]\d{2})$/, '$1:00');
  return Date.parse(dateTime);
}
