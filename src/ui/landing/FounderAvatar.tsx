/**
 * The founder, drawn in the mark's style (HidamariMark): curly brown hair, sleepy happy eyes, an amber
 * sweater, in a circle of sunlight. Decorative: the name next to it says who it is.
 */
export function FounderAvatar({ size = 96 }: { size?: number }) {
  const hair = "#6B4226";
  const curls: readonly [number, number, number][] = [
    // Around the head, from the left shoulder over the top to the right shoulder.
    [32, 78, 10],
    [28, 64, 11],
    [31, 49, 12],
    [40, 37, 12],
    [53, 30, 13],
    [67, 30, 13],
    [80, 37, 12],
    [89, 49, 12],
    [92, 64, 11],
    [88, 78, 10],
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="founder-avatar-circle">
          <circle cx="60" cy="60" r="60" />
        </clipPath>
      </defs>
      <g clipPath="url(#founder-avatar-circle)">
        <circle cx="60" cy="60" r="60" fill="#EFDCC0" />
        <circle cx="92" cy="22" r="22" fill="#F2A33A" opacity="0.35" />
        {/* Sweater */}
        <path d="M22 120 C24 96 40 88 60 88 C80 88 96 96 98 120 Z" fill="#E8952F" />
        <path d="M50 89 Q60 98 70 89" fill="none" stroke="#C97A1E" strokeWidth="3" strokeLinecap="round" />
        {/* Hair behind the face */}
        {curls.map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={hair} />
        ))}
        <rect x="34" y="44" width="52" height="40" rx="14" fill={hair} />
        {/* Neck and face */}
        <rect x="53" y="76" width="14" height="12" rx="5" fill="#E9BE98" />
        <ellipse cx="60" cy="60" rx="23" ry="25" fill="#F3CFAE" />
        {/* Curly fringe */}
        <circle cx="45" cy="40" r="9" fill={hair} />
        <circle cx="56" cy="36" r="9" fill={hair} />
        <circle cx="67" cy="37" r="8.5" fill={hair} />
        <circle cx="76" cy="43" r="7.5" fill={hair} />
        <g fill="none" stroke="#8A5A3B" strokeWidth="1.6" strokeLinecap="round" opacity="0.7">
          <path d="M42 40 q3 -4 6 0" />
          <path d="M53 35 q3 -4 6 0" />
          <path d="M64 36 q3 -4 6 0" />
        </g>
        {/* Sleepy happy eyes, like the sun's */}
        <g fill="none" stroke="#33291F" strokeWidth="2.6" strokeLinecap="round">
          <path d="M47 61 Q51 65 55 61" />
          <path d="M65 61 Q69 65 73 61" />
        </g>
        <ellipse cx="46" cy="69" rx="4.5" ry="3" fill="#F2A08A" opacity="0.6" />
        <ellipse cx="74" cy="69" rx="4.5" ry="3" fill="#F2A08A" opacity="0.6" />
        <path d="M55 72 Q60 76 65 72" fill="none" stroke="#33291F" strokeWidth="2.2" strokeLinecap="round" />
      </g>
    </svg>
  );
}
