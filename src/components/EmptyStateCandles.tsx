import { ReactNode } from 'react';

interface EmptyStateCandlesProps {
  title: string;
  subtitle?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyStateCandles({
  title,
  subtitle,
  compact = false,
  className = '',
}: EmptyStateCandlesProps) {
  const iconSize = compact ? 22 : 26;

  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'py-2 px-3' : 'py-4 px-4'
      } ${className}`.trim()}
    >
      <div
        className={`empty-circle-float ${
          compact ? 'w-10 h-10 mb-2.5' : 'w-12 h-12 mb-3'
        } rounded-full bg-[#18181F] border border-white/[0.07] flex items-center justify-center mx-auto shrink-0`}
        aria-hidden="true"
      >
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Left candlestick (hollow matte body, white stroke) */}
          <g>
            <line
              x1="10.5"
              y1="6.5"
              x2="10.5"
              y2="11"
              stroke="#E4E4E7"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <line
              x1="10.5"
              y1="22"
              x2="10.5"
              y2="26"
              stroke="#E4E4E7"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <rect
              x="7.2"
              y="11"
              width="6.6"
              height="11"
              rx="1.6"
              fill="#141419"
              stroke="#F4F4F5"
              strokeWidth="1.8"
            />
          </g>

          {/* Right candlestick (solid crisp white body) */}
          <g>
            <line
              x1="21.5"
              y1="5.5"
              x2="21.5"
              y2="9.5"
              stroke="#F4F4F5"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <line
              x1="21.5"
              y1="20.5"
              x2="21.5"
              y2="25"
              stroke="#F4F4F5"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <rect
              x="18.2"
              y="9.5"
              width="6.6"
              height="11"
              rx="1.6"
              fill="#F4F4F5"
            />
          </g>
        </svg>
      </div>

      <div className="text-sm font-semibold text-[#F4F4F5]">{title}</div>
      {subtitle && (
        <p
          className={`${
            compact ? 'text-[9px]' : 'text-[9.5px]'
          } leading-snug text-zinc-500 mt-1 max-w-[280px]`}
        >
          {subtitle}
        </p>
      )}
    </div>
  );
}
