import { parseIntakeKey } from '../contacts/intake-key';
import { normalizeEmail, normalizePhone } from '../scan/contact-key';
import { coerceLinkedInInput } from '../scan/linkedin';
import { hasControlChars } from '../security/control-chars';

export interface GuestCardInput {
  name: string;
  requestId: string;
  email?: string;
  phone?: string;
  company?: string;
  role?: string;
  linkedin?: string;
  linkedinSlug?: string;
}

const limits = { name: 120, email: 200, phone: 60, company: 120, role: 120, linkedin: 500 };
type Field = keyof typeof limits;
type Result = { ok: true; value: GuestCardInput } | { ok: false; error: string };

export function parseGuestCardInput(body: unknown): Result {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Expected guest card details.' };
  }
  const { consent, requestId: rawId, ...fields } = body as Record<string, unknown>;
  if (consent !== true) return { ok: false, error: 'Confirm you want to share your details.' };
  const requestId = parseIntakeKey(rawId);
  if (!requestId) return { ok: false, error: 'Invalid request ID.' };

  // Anonymous callers cannot choose a destination, identity key or private contact fields.
  const clean: Partial<Record<Field, string>> = {};
  for (const [key, raw] of Object.entries(fields)) {
    if (!Object.hasOwn(limits, key)) return { ok: false, error: 'Unknown guest card field.' };
    const field = key as Field;
    if (typeof raw !== 'string' || hasControlChars(raw) || /[\t\u202a-\u202e\u2066-\u2069]/.test(raw)
        || raw.trim().length > limits[field]) {
      return { ok: false, error: 'Invalid ' + field + '.' };
    }
    if (raw.trim()) clean[field] = raw.trim();
  }

  const { name, email, phone, linkedin, company, role } = clean;
  if (!name) return { ok: false, error: 'Enter your name.' };
  if (!email && !phone && !linkedin) {
    return { ok: false, error: 'Add an email, phone number or LinkedIn link.' };
  }
  const value: GuestCardInput = { name, requestId };
  if (email) {
    const address = normalizeEmail(email);
    if (!address || /[<>,;:"\\]/.test(address)) return { ok: false, error: 'Enter a valid email.' };
    value.email = address;
  }
  if (phone) {
    if (!/^\+?[0-9 .()-]+$/.test(phone) || !normalizePhone(phone) || phone.replace(/\D/g, '').length > 15) {
      return { ok: false, error: 'Enter a phone number with 10 to 15 digits.' };
    }
    value.phone = phone;
  }
  if (linkedin) {
    const ref = coerceLinkedInInput(linkedin);
    if (!ref || ref.url.length > limits.linkedin || (!ref.businessCard &&
        (!ref.slug || !/^[\p{L}\p{M}\p{N}_.-]{1,200}$/u.test(ref.slug) || !/[\p{L}\p{N}]/u.test(ref.slug)))) {
      return { ok: false, error: 'Enter a LinkedIn profile or business card link.' };
    }
    value.linkedin = ref.url;
    if (ref.slug) value.linkedinSlug = ref.slug;
  }
  if (company) value.company = company;
  if (role) value.role = role;
  return { ok: true, value };
}
