/** Shared vector artwork for the public ticket and its social card. */
export default function BengaluruPassArt({ jade = '#A5E8BF', print = '#0B2218' }: {
  jade?: string; print?: string;
}) {
  return (
    <svg width="320" height="448" viewBox="0 0 320 448">
      <path
        fill={jade}
        d="M22 0H298Q320 0 320 22V331a18 18 0 0 0 0 36V426Q320 448 298 448H22Q0 448 0 426V367a18 18 0 0 0 0-36V22Q0 0 22 0Z"
      />
      <g stroke={print} fill="none">
        <path d="M26 349H294" strokeDasharray="6 6" strokeWidth="2" />
        <path d="M28 55H292M28 305H292M28 313H292" strokeWidth="2" />
        {/* Intaglio lines behind the domes of Vidhana Soudha. */}
        {Array.from({ length: 18 }, (_, i) => (
          <path key={i} d={`M0 ${251 + i * 4} Q160 ${84 + i * 7} 320 ${251 + i * 4}`} strokeOpacity=".35" />
        ))}
      </g>
      <g fill={print}>
        <path d="M32 300V243H95V229H225V243H288V300Z" />
        {[60, 160, 260].map(x => (
          <g key={x} transform={`translate(${x} ${x === 160 ? 224 : 239}) scale(${x === 160 ? 1 : 0.62})`}>
            <path d="M-44 0H44V-7H31V-20H36V-24H29Q29-46 4-52L0-68L-4-52Q-29-46-29-24H-36V-20H-31V-7H-44Z" />
            <path d="M-22-7V-16M-11-7V-16M0-7V-16M11-7V-16M22-7V-16" stroke={jade} strokeWidth="5" />
          </g>
        ))}
        {Array.from({ length: 21 }, (_, i) => (
          <path key={i} d={`M${40 + 12 * i} 293V${i >= 5 && i <= 15 ? 240 : 253}`} stroke={jade} strokeWidth="6" />
        ))}
      </g>
      {/* Decorative stub. */}
      {Array.from({ length: 40 }, (_, i) => (
        <rect key={i} x={31 + i * 6.5} y="379" width={[2, 5, 2, 3, 4, 1, 5][i % 7]} height="40" fill={print} />
      ))}
    </svg>
  );
}
