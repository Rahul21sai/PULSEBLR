type ChatTime = { rest: string; after?: number; before?: number; clear?: boolean };

// Parse before chat punctuation normalization removes the colon. Require an
// explicit clock marker (minutes or AM/PM) so a day number is never a time.
const clock = /\b(?:(?:that\s+)?start(?:s|ing)?\s+)?(at\s+or\s+after|at\s+or\s+before|after|before|at)\s+(\d{1,2})(?::(\d{2}))?(?:\s*([ap](?:\.m\.?|m)))?(?![\w:])(?:\s+ist\b)?/gi;

/** Inclusive lower and exclusive upper bounds, in minutes from midnight IST. */
export function parseChatTime(raw: string): ChatTime {
  const clear = /\bany start time\b/i;
  if (clear.test(raw)) return { rest: raw.replace(clear, '').trim(), clear: true };

  const result: ChatTime = { rest: raw };
  for (const match of raw.matchAll(clock)) {
    const [clause, op, hours, minutes, suffix] = match;
    const hour = Number(hours);
    const minute = Number(minutes ?? 0);
    if ((!suffix && !minutes) || minute > 59 || (suffix ? hour < 1 || hour > 12 : hour > 23)) continue;

    // Do not silently turn an end time, alternative or unsupported range into
    // a single start time. Two comparisons joined with "and" are supported.
    const prefix = raw.slice(0, match.index);
    const tail = raw.slice(match.index + clause.length);
    if (/\bend(?:s|ing)?\s*$/i.test(prefix) || /^\s*(?:[–—-]|(?:to|until|through|or)\s+\d)/i.test(tail) ||
        /\bor\s*$/i.test(prefix)) return { rest: raw };
    const start = (suffix ? hour % 12 + (/p/i.test(suffix) ? 12 : 0) : hour) * 60 + minute;
    const operator = op.toLowerCase().replace(/\s+/g, ' ');
    if (!operator.endsWith('before')) result.after = start + Number(operator === 'after');
    if (!operator.endsWith('after')) result.before = start + Number(operator !== 'before');
    result.rest = result.rest.replace(clause, '');
  }
  if (result.after === undefined && result.before === undefined) return result;
  result.rest = result.rest.trim().replace(/\s+([.,!?])/g, '$1').replace(/^and$/i, '');
  return result;
}
