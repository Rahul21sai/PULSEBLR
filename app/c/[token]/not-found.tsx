import Link from 'next/link';

export default function CardNotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-[var(--paper)] px-6">
      <div className="max-w-[360px] text-center">
        <span aria-hidden="true" className="material-symbols-outlined text-[40px] text-[var(--ink-3)]">link_off</span>
        <h1 className="ty-section mt-3 text-[var(--ink)]">That card is not available</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ink-2)]">
          The link may have been replaced, or its owner turned the card off. Ask them to show
          you their code again.
        </p>
        <Link
          href="/"
          className="pressable mt-5 inline-flex h-10 items-center r-touch bg-[var(--ink)] px-5 text-[13.5px] font-semibold text-[var(--accent-ink)]"
        >
          About PulseBLR
        </Link>
      </div>
    </main>
  );
}
