/** 32 random bytes encoded as unpadded base64url. Shared by the scanner and exchange routes. */
export function isExchangeToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}
