/**
 * The Hidamari mark (neutral version): a sleepy sun on its patch of light. Decorative next to the
 * name, so it's hidden from screen readers. Source: docs/assets/brand/hidamari-logo.svg.
 */
export function HidamariMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="20 16 160 166" aria-hidden="true" focusable="false">
      <path
        d="M48 150 H152 L170 178 H30 Z"
        fill="#EFDCC0"
        stroke="#EFDCC0"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <g stroke="#E2C79F" strokeWidth="3" strokeLinecap="round">
        <line x1="100" y1="153" x2="104" y2="176" />
        <line x1="43" y1="164" x2="157" y2="164" />
      </g>
      <ellipse cx="100" cy="164" rx="34" ry="6" fill="#33291F" opacity="0.14" />
      <g stroke="#E8952F" strokeWidth="9" strokeLinecap="round">
        <line x1="100" y1="36" x2="100" y2="22" />
        <line x1="142" y1="54" x2="152" y2="44" />
        <line x1="58" y1="54" x2="48" y2="44" />
        <line x1="160" y1="98" x2="174" y2="98" />
        <line x1="40" y1="98" x2="26" y2="98" />
      </g>
      <circle cx="100" cy="98" r="46" fill="#E8952F" />
      <path
        d="M72 84 A32 32 0 0 1 96 64"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="6"
        strokeLinecap="round"
        opacity="0.45"
      />
      <g fill="none" stroke="#33291F" strokeWidth="4" strokeLinecap="round">
        <path d="M80 100 Q86 106 92 100" />
        <path d="M108 100 Q114 106 120 100" />
      </g>
    </svg>
  );
}
