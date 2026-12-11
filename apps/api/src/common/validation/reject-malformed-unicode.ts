export function rejectMalformedUnicode({ value }: { value: unknown }): unknown {
  // Some class-validator checks throw on unpaired UTF-16 surrogates.
  return typeof value === 'string' && /[\uD800-\uDFFF]/u.test(value)
    ? undefined
    : value;
}
