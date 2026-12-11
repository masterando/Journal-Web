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
  const sizeClass = size === 'xs' ? 'text-[9px]' : 'text-[10px]';

  return (
    <span
      className={`shrink-0 text-zinc-500 font-mono font-medium leading-none tabular-nums ${sizeClass} ${className}`}
    >
      #{number}
    </span>
  );
}
