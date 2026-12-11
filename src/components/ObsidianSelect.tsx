import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ObsidianSelectOption {
  value: string;
  label: string;
}

interface ObsidianSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: ObsidianSelectOption[];
  ariaLabel?: string;
  className?: string;
  triggerClassName?: string;
  fullWidth?: boolean;
  align?: 'left' | 'right';
}

export function ObsidianSelect({
  value,
  onChange,
  options,
  ariaLabel,
  className = '',
  triggerClassName = '',
  fullWidth = false,
  align = 'left',
}: ObsidianSelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      className={`relative ${fullWidth ? 'w-full' : 'inline-block'} ${className}`}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`${
          fullWidth ? 'w-full' : ''
        } inline-flex items-center justify-between gap-2 bg-[#1A1A20] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-zinc-200 hover:border-white/[0.18] focus:outline-none focus:border-white/25 transition-colors cursor-pointer ${triggerClassName}`}
      >
        <span className="truncate">{selectedOption?.label ?? ''}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-zinc-500 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-zinc-300' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute top-full ${
            align === 'right' ? 'right-0' : 'left-0'
          } min-w-full w-max max-w-[220px] mt-1.5 rounded-xl bg-[#1A1A20] border border-white/[0.12] shadow-xl shadow-black/60 py-1 z-50 max-h-60 overflow-y-auto obsidian-scroll`}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-1.5 text-xs flex items-center justify-between gap-3 text-left transition-colors cursor-pointer hover:bg-white/[0.06] ${
                  isSelected ? 'text-white font-medium bg-white/[0.04]' : 'text-zinc-300'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="h-3.5 w-3.5 text-white shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
