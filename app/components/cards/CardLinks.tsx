import type { PublicCardDTO } from '@/lib/contacts/types';
import { publicCardWebLinks } from '@/lib/cards/public-card';
import styles from './CardDesign.module.css';

export default function CardLinks({ card }: { card: PublicCardDTO }) {
  const links = publicCardWebLinks(card).map(link => ({ ...link, external: true }));
  if (card.phone) links.push({ label: card.phone, url: `tel:${card.phone}`, external: false });
  if (card.email) links.push({ label: card.email, url: `mailto:${card.email}`, external: false });
  if (!links.length) return null;
  return (
    <ul className={styles.links}>
      {links.map((link, index) => (
        <li key={`${index}:${link.url}`}>
          <a href={link.url} target={link.external ? '_blank' : undefined}
            rel={link.external ? 'noopener noreferrer' : undefined} className={`pressable ${styles.contactLink}`}>
            <span className="[overflow-wrap:anywhere]">{link.label}</span>
            <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
              {link.external ? 'open_in_new' : link.url.startsWith('tel:') ? 'call' : 'mail'}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
