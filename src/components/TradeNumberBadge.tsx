interface TradeNumberBadgeProps {
  number: number;
  size?: 'sm' | 'xs';
  className?: string;
}

export function TradeNumberBadge({
  number,
  size = 'sm',
  className = '',
}: TradeNumberBadgeProps) {
  const sizeClass =
    size === 'xs'
      ? 'min-w-[19px] h-[15px] px-1 text-[9px]'
      : 'min-w-[22px] h-[17px] px-1.5 text-[10px]';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 rounded-full bg-transparent border border-zinc-400/55 text-zinc-400 font-sans font-medium leading-none tabular-nums ${sizeClass} ${className}`}
    >
      {number}
    </span>
  );
}
