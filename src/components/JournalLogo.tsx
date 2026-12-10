interface JournalLogoProps {
  size?: number;
  className?: string;
}

export function JournalLogo({ size = 32, className = '' }: JournalLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 block ${className}`.trim()}
      aria-label="Journal logo"
      role="img"
    >
      {/* Outer rounded dark squircle container */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill="#18181D"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="1.4"
      />

      {/* Left candlestick (shorter, positioned slightly lower) */}
      <line
        x1="22"
        y1="19"
        x2="22"
        y2="50"
        stroke="#F4F4F5"
        strokeWidth="3.5"
        strokeLinecap="butt"
      />
      <rect x="15.5" y="26" width="13" height="17" rx="3.5" fill="#F4F4F5" />

      {/* Right candlestick (taller, positioned slightly higher) */}
      <line
        x1="42"
        y1="11"
        x2="42"
        y2="52"
        stroke="#F4F4F5"
        strokeWidth="3.5"
        strokeLinecap="butt"
      />
      <rect x="35.5" y="17.5" width="13" height="27" rx="3.5" fill="#F4F4F5" />
    </svg>
  );
}
