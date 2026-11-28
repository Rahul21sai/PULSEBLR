import type { PublicCardDTO } from '@/lib/contacts/types';
import { publicCardWebLinks } from '@/lib/cards/public-card';

export default function CardLinks({ card }: { card: PublicCardDTO }) {
  const links = publicCardWebLinks(card).map(link => ({ ...link, external: true }));
  if (card.phone) links.push({ label: card.phone, url: `tel:${card.phone}`, external: false });
  if (card.email) links.push({ label: card.email, url: `mailto:${card.email}`, external: false });
  if (!links.length) return null;
  return <div className="mt-5 flex flex-col gap-2">{links.map((link, index) => <a key={`${index}:${link.url}`}
    href={link.url} target={link.external ? '_blank' : undefined} rel={link.external ? 'noopener noreferrer' : undefined}
    className="flex min-h-11 items-center gap-3 r-touch bg-[var(--paper)] px-4 py-3 text-left text-[13.5px] font-medium text-[var(--ink)] pressable">
    <span aria-hidden="true" className="material-symbols-outlined text-[19px] text-[var(--ink-2)]">{link.external ? 'open_in_new' : link.url.startsWith('tel:') ? 'call' : 'mail'}</span>
    <span className="min-w-0 break-words">{link.label}</span>
  </a>)}</div>;
}
