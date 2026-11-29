// The raw Cookie header must come from a test account on the chosen origin.
// Keep it in the process environment so diagnostic output contains no session credentials.
export function readMemberDirectory(url: URL): Promise<Response> {
  const cookie = process.env.PULSEBLR_DIAG_COOKIE;
  if (!cookie) throw new Error('Set PULSEBLR_DIAG_COOKIE to a signed-in test session for the diagnostic origin.');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) {
    throw new Error('The diagnostic origin needs HTTPS or HTTP on localhost.');
  }
  return fetch(url, {
    headers: { Cookie: cookie },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
}
