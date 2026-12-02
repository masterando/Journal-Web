import React, { useEffect, useRef, useState } from 'react';
import { HTMLMotionProps, motion } from 'motion/react';

export const obsidianSpring = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
  mass: 0.8,
};

export const obsidianEase = [0.22, 1, 0.36, 1] as const;

export interface AnimatedNumberProps {
  value: number;
  format: (value: number) => string;
  privacyMode?: boolean;
  maskedText?: string;
  duration?: number;
  className?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AnimatedNumber({
  value,
  format,
  privacyMode = false,
  maskedText,
  duration = 450,
  className,
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState<number>(value);
  const currentValueRef = useRef<number>(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (
      privacyMode ||
      prefersReducedMotion() ||
      !Number.isFinite(value) ||
      !Number.isFinite(currentValueRef.current) ||
      currentValueRef.current === value ||
      duration <= 0
    ) {
      currentValueRef.current = value;
      setDisplayValue(value);
      return;
    }

    const from = currentValueRef.current;
    const delta = value - from;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = progress >= 1 ? value : from + delta * eased;

      currentValueRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [value, privacyMode, duration]);

  const rendered = privacyMode
    ? maskedText ?? format(value)
    : format(displayValue);

  return <span className={className}>{rendered}</span>;
}

export interface BentoEnterProps extends HTMLMotionProps<'div'> {
  delay?: number;
  index?: number;
  stagger?: number;
  children: React.ReactNode;
}

export function BentoEnter({
  delay,
  index,
  stagger = 0.04,
  transition,
  children,
  ...rest
}: BentoEnterProps) {
  const computedDelay =
    delay !== undefined
      ? delay
      : index !== undefined
      ? Math.min(index * stagger, 0.35)
      : 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.22,
        ease: obsidianEase,
        delay: computedDelay,
        ...transition,
      }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export const StaggerCard = BentoEnter;

export interface KpiSheenBarProps extends HTMLMotionProps<'div'> {
  children: React.ReactNode;
}

export function KpiSheenBar({
  className = '',
  onMouseMove,
  onMouseEnter,
  onMouseLeave,
  children,
  ...rest
}: KpiSheenBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);

  const syncCursor = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    syncCursor(e);
    onMouseMove?.(e);
  };

  const handleMouseEnter = (e: React.MouseEvent<HTMLDivElement>) => {
    syncCursor(e);
    if (barRef.current) {
      barRef.current.dataset.sheenActive = 'true';
    }
    onMouseEnter?.(e);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    if (barRef.current) {
      delete barRef.current.dataset.sheenActive;
    }
    onMouseLeave?.(e);
  };

  return (
    <motion.div
      ref={barRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`kpi-sheen-bar ${className}`.trim()}
      {...rest}
    >
      {children}
    </motion.div>
  );
}
