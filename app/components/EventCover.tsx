'use client';

import { useCallback, useState } from 'react';
import { categoryAccent, dateBlockIST, monogram } from '@/lib/format';

// Only public Luma asset paths are eligible. Signed URLs and other publishers stay unchanged.
const LUMA_ASSET = /^https:\/\/images\.lumacdn\.com\/((?:uploads|api-uploads|gallery-images)\/[\w-]+\/[\w-]+(?:\.\w+)?)$/;
const LUMA_THUMBNAIL = 'https://images.lumacdn.com/cdn-cgi/image/format=auto,fit=cover,anim=false,quality=75,width=128,height=128/$1';

// Fine linework for wide grid posters. Reuse the same four sets of paths across the feed.
const forms = [
  'M-62 0a62 34 0 1 0 124 0a62 34 0 1 0 -124 0',
  'M-40 -48h80q8 0 8 8v80q0 8 -8 8h-80q-8 0 -8 -8v-80q0 -8 8 -8',
  'M0 -61Q68 -8 46 30T-46 30Q-68 -8 0 -61Z',
  'M-61 0C-61 -67 61 67 61 0S-61 67 -61 0Z',
].map((d, variant) => (
  <svg key={d} className="cover-etching" viewBox="-70 -70 140 140" fill="none" stroke="currentColor" aria-hidden="true">
    {Array.from({ length: 18 }, (_, i) =>
      <path key={i} d={d} transform={`rotate(${i * [10, 5, 7, 10][variant]})`} />
    )}
  </svg>
));

function posterArt(title: string) {
  let seed = 0;
  for (const char of title) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  return forms[seed % forms.length];
}

/**
 * Event cover image, and the thing shown when there isn't one.
 *
 * Uses a plain <img>, not next/image, on purpose: covers come from a long and
 * growing list of third-party CDNs (lumacdn.com, allevents.in, cloudfront for
 * Unstop, Meetup's photo hosts, Bevy's storage). next/image would need every one
 * declared in next.config remotePatterns, so the day a source changes CDN every
 * image 500s. A lazy <img> degrades to "no image" instead, which the fallback
 * already handles.
 *
 * ─── THE FALLBACK IS THE FEED'S IDENTITY, NOT AN EDGE CASE ─────────────────────────────────────
 *
 * Measured on the ranked feed: 40% of the first 20 rows have no `imageUrl` (29% corpus-wide), in an
 * unbroken run from rank 15 down. The whole design system is built on "covers are the only colour",
 * so for two rows in five the fallback is what the reader actually sees — and it used to be a
 * two-letter monogram, which carries no information whatsoever. `PB` tells you nothing you could
 * act on.
 *
 * So when the caller knows the date, the fallback IS the date, set in the display face in the
 * category tint. It reads as a designed tile rather than a placeholder, and the information on it is
 * the first thing a reader deciding "is this worth my evening" needs.
 *
 * `date` is OPTIONAL and the monogram is still here, deliberately: the event page's hero, its
 * related-event thumbnails and the tracker's kanban cards all call this component and are owned
 * elsewhere. They keep exactly what they had until their owners choose to pass a date.
 *
 * The tile is `aria-hidden` like the image it replaces. That is why the visual repeat of the date
 * beside the rail's own copy costs a screen-reader user nothing — they hear it once, from the row.
 */
export default function EventCover({
  src,
  title,
  category,
  className = '',
  monogramSize = 'text-lg',
  date,
  thumbnail = false,
  poster = false,
}: {
  src?: string;
  title: string;
  category?: string;
  className?: string;
  monogramSize?: string;
  /** When given, a coverless event shows this date instead of a monogram. */
  date?: string | Date;
  /** Request small artwork for compact list tiles. A failed thumbnail retries the publisher's original. */
  thumbnail?: boolean;
  poster?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const small = thumbnail ? src?.replace(LUMA_ASSET, LUMA_THUMBNAIL) : undefined;
  const imageSrc = small && small !== failedSrc ? small : src;
  // A server-rendered image can fail before React attaches its error listener.
  const checkInitialImage = useCallback((image: HTMLImageElement | null) => {
    if (image?.complete && image.naturalWidth === 0) setFailedSrc(imageSrc);
  }, [imageSrc]);
  const accent = categoryAccent(category);

  if (!src || src === failedSrc) {
    /*
     * FLAT tint, never a 135° two-tone gradient.
     *
     * A saturated diagonal made every one of these shout louder than the real photographs beside
     * it — which inverts the system: the photograph is content, the tile is chrome. A pale wash of
     * the category colour with the type in that same colour keeps the category signal, stays quiet
     * next to real imagery, and is the one sanctioned use of category colour (it may tint a block
     * or carry a thin spine; it may never become a badge or a fill).
     */
    /*
     * THE TYPE MIX WAS 78% AND SEVEN CATEGORIES FAILED CONTRAST AT IT. Measured in the browser over
     * all 22 accents, type on its own 12% wash: at 78% the worst is Hardware/Robotics at **2.45:1**,
     * and `Meetup` — one of the commonest categories in the corpus — sits at 2.82:1. Seven fail even
     * the 3:1 floor that only large text is allowed, and seventeen fail 4.5:1. That was already true
     * of the shipped monogram; the date tile would have inherited it and made it worse, because the
     * month label is ~11px and 11px type gets no large-text exemption.
     *
     * At 50% the worst case is 4.59:1 and all 22 pass 4.5:1 at any size. The tile reads as ink with
     * a category cast rather than as a coloured object, which is also the right answer to a second
     * problem: `categoryAccent('AI/ML')` was byte-identical to the accent of the retired palette, and
     * AI/ML is the largest category in the corpus. At 78% the commonest tile in the feed was painted
     * in the one colour reserved for "you can act on this".
     *
     * NOTE: the accent has since moved to a deep green while `CATEGORY_ACCENTS` in `lib/format.ts`
     * still holds the old Apple hues, so the collision is gone but the two scales no longer belong to
     * one palette. That scale is a categorical set and was deliberately left out of the token sweep.
     */
    const tint = {
      background: `color-mix(in srgb, ${accent} 12%, var(--surface))`,
      color: `color-mix(in srgb, ${accent} 50%, var(--ink))`,
      // `var(--rule)`, not the `rgba(0,0,0,0.05)` this used to be. It is a HAIRLINE — the edge that
      // stops a pale tinted tile dissolving into the paper — and hairlines have exactly one value in
      // this system. The alpha black was also the last raw colour in this file, invisible to the hex
      // sweep because it is inline style rather than a class.
      boxShadow: 'inset 0 0 0 1px var(--rule)',
    };

    if (date) {
      const { day, month } = dateBlockIST(date);
      return (
        /* Sizes itself from the box it is given — see `.cover-date` in globals.css. One
           implementation therefore serves a 76px square on a phone, a 104px one on a desktop row
           and a 16:9 grid tile, with no size prop to keep in step at four call sites. */
        <div className={`cover-date ${className}`} style={tint} aria-hidden="true">
          {poster && posterArt(title)}
          {category && <span className="cover-date-topic">{category}</span>}
          <span className="cover-date-day tnum">{day}</span>
          <span className="cover-date-month">{month}</span>
        </div>
      );
    }

    return (
      <div className={`cover-fallback ${monogramSize} ${className}`} style={tint} aria-hidden="true">
        {monogram(title)}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- third-party CDNs, see file header
    <img
      key={imageSrc}
      ref={checkInitialImage}
      src={imageSrc}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(imageSrc)}
      className={`cover ${className}`}
    />
  );
}
