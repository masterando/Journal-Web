interface PairLabelProps {
  pair: string;
  className?: string;
}

const NUMERIC_PREFIX_RE = /^(\d+)(.+)$/;

export function splitPairPrefix(pair: string): { prefix: string | null; rest: string } {
  const match = NUMERIC_PREFIX_RE.exec(pair);
  if (!match) {
    return { prefix: null, rest: pair };
  }
  return { prefix: match[1], rest: match[2] };
}

export function PairLabel({ pair, className }: PairLabelProps) {
  const { prefix, rest } = splitPairPrefix(pair);

  if (!prefix) {
    return className ? <span className={className}>{pair}</span> : <>{pair}</>;
  }

  return (
    <span className={className}>
      <span className="text-[0.72em] opacity-45 font-medium mr-[1px]">{prefix}</span>
      {rest}
    </span>
  );
}
