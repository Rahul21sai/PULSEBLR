import type { ParsedPerson } from './types';
import { classifyUrlInto } from './urls';

export const CARD_TEXT_LIMIT = 4000;

const EMAIL = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i;
const LINK = /(?:^|[\s<(])((?:https?:\/\/|www\.|linkedin\.com\/in\/|github\.com\/|x\.com\/)[^\s<>"|]+)/gi;

function readLink(value: string, person: ParsedPerson) {
  const link = value.replace(/[.,;)>]+$/, '');
  try {
    const url = new URL(/^https?:\/\//i.test(link) ? link : 'https://' + link);
    if (url.username || url.password || !url.hostname.includes('.')) return;
    if (!['https:', 'http:'].includes(url.protocol)) return;
    classifyUrlInto(url.href, person);
  } catch {
    // A partial or misread address can be corrected in review.
  }
}

function phoneOnLine(line: string): string | undefined {
  const value = line.replace(/^(?:phone|telephone|tel|mobile|mob|cell|call)\s*[:.]?\s*/i, '');
  if (!/^[+\d(][\d\s().-]*\d$/.test(value)) return;
  const digits = value.replace(/\D/g, '').length;
  return digits >= (value === line ? 10 : 7) && digits <= 15 ? value : undefined;
}

/** Suggest only details printed on the card. Never derive an employer, email or name from a URL. */
export function parsePrintedCard(text: string): ParsedPerson {
  const lines = text.slice(0, CARD_TEXT_LIMIT).split(/[\r\n|•]+/).map(line => line.trim()).filter(Boolean);
  const person: ParsedPerson = {};
  for (const line of lines) {
    const label = /^(name|full name|role|title|designation|company|organisation|organization|org|website|web)\s*:\s*(.+)$/i.exec(line);
    if (label) {
      const [, key, value] = label;
      switch (key.toLowerCase()) {
        case 'name': case 'full name': person.name ??= value; break;
        case 'role': case 'title': case 'designation': person.role ??= value; break;
        case 'company': case 'organisation': case 'organization': case 'org': person.company ??= value; break;
        default:
          if (/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(value)) readLink(value, person);
      }
    }
    const email = line.replace(LINK, ' ').match(EMAIL)?.[0];
    if (email && !person.email) person.email = email;
    const phone = phoneOnLine(line);
    if (phone && !person.phone) person.phone = phone;
    for (const match of line.matchAll(LINK)) readLink(match[1], person);
  }

  // An unlabeled employer or job title can look exactly like a name. Prefill an unlabeled
  // name only when a printed email or LinkedIn handle corroborates a word on that line.
  if (!person.name) {
    const handle = [person.email?.split('@')[0], person.linkedinSlug].filter(Boolean).join(' ').toLowerCase();
    const name = lines.find(line =>
      /^[\p{L}\p{M}.'’\-]+(?:\s+[\p{L}\p{M}.'’\-]+){1,4}$/u.test(line) &&
      line.toLowerCase().split(/[\s.'’\-]+/).some(word => word.length > 2 && handle.includes(word))
    );
    if (name) person.name = name;
  }
  const headings = lines.filter(line =>
    line !== person.name && /^[\p{L}\p{M}\s&.,'’\-]{2,80}$/u.test(line)
  );
  if (!person.role) {
    const role = headings.find(line => /\b(?:founder|engineer|architect|designer|developer|director|manager|consultant|analyst|scientist|president|CEO|CTO)\b/i.test(line));
    if (role) person.role = role;
  }
  if (!person.company) {
    const domain = person.email?.split('@')[1]?.split('.')[0]?.toLowerCase();
    const company = headings.find(line => line !== person.role && (
      /\b(?:labs|limited|ltd\.?|inc\.?|LLP|technologies|solutions|systems|studio)$/i.test(line) ||
      (domain && line.toLowerCase().replace(/[^a-z0-9]/g, '') === domain)
    ));
    if (company) person.company = company;
  }
  return person;
}
