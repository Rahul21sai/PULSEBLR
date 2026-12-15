/** A Google app password can be pasted as four groups of four characters. */
export function gmailAppPassword(value?: string): string | null {
  const compact = value?.replace(/\s/g, '');
  return compact && /^[a-z0-9]{16}$/i.test(compact) ? compact : null;
}

/** pulseblr-smtp pins official Nodemailer separately from Auth.js's optional v7/v8 peer. */
export async function gmailTransport(user: string, pass: string) {
  const { createTransport } = await import('pulseblr-smtp');
  return createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true, forceAuth: true,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    auth: { user, pass },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
}
