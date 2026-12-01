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
      {/* Flush rounded-square container (no outer padding) */}
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="16"
        fill="#141417"
        stroke="#F4F4F5"
        strokeWidth="2.2"
      />

      {/* Left candlestick (slightly lower, matte black body with crisp white border) */}
      <line
        x1="22"
        y1="20"
        x2="22"
        y2="27"
        stroke="#F4F4F5"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <line
        x1="22"
        y1="45"
        x2="22"
        y2="51"
        stroke="#F4F4F5"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <rect
        x="16.5"
        y="27"
        width="11"
        height="18"
        rx="2.5"
        fill="#09090B"
        stroke="#F4F4F5"
        strokeWidth="2.2"
      />

      {/* Right candlestick (slightly higher, solid crisp white body) */}
      <line
        x1="42"
        y1="13"
        x2="42"
        y2="19"
        stroke="#F4F4F5"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <line
        x1="42"
        y1="38"
        x2="42"
        y2="45"
        stroke="#F4F4F5"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <rect
        x="36.5"
        y="19"
        width="11"
        height="19"
        rx="2.5"
        fill="#F4F4F5"
      />
    </svg>
  );
}
