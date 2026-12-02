import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';

export interface ObsidianDatePickerProps {
  value: string;
  onChange: (val: string) => void;
  includeTime?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  triggerClassName?: string;
  fullWidth?: boolean;
  variant?: 'default' | 'modal';
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const POPOVER_WIDTH = 256;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

interface ParsedDateValue {
  year: number;
  month: number; // 0-indexed
  day: number;
  hour: number;
  minute: number;
}

function parseDateValue(value: string): ParsedDateValue | null {
  if (!value) return null;
  const match = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;

  if (
    !Number.isFinite(year) ||
    month < 0 ||
    month > 11 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  return {
    year,
    month,
    day,
    hour: Math.min(23, Math.max(0, Number.isFinite(hour) ? hour : 0)),
    minute: Math.min(59, Math.max(0, Number.isFinite(minute) ? minute : 0)),
  };
}

function formatOutputValue(
  year: number,
  month: number,
  day: number,
  includeTime: boolean,
  hour: number,
  minute: number
): string {
  const datePart = `${year}-${pad2(month + 1)}-${pad2(day)}`;
  if (!includeTime) return datePart;
  return `${datePart}T${pad2(hour)}:${pad2(minute)}`;
}

function formatTriggerDisplay(parsed: ParsedDateValue | null, includeTime: boolean): string {
  if (!parsed) return '';
  const dateLabel = `${MONTH_SHORT[parsed.month]} ${pad2(parsed.day)}, ${parsed.year}`;
  if (!includeTime) return dateLabel;
  return `${dateLabel} · ${pad2(parsed.hour)}:${pad2(parsed.minute)}`;
}

interface CalendarDayCell {
  year: number;
  month: number;
  day: number;
  isOutside: boolean;
}

function buildCalendarGrid(viewYear: number, viewMonth: number): CalendarDayCell[] {
  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const prevMonthDate = new Date(viewYear, viewMonth, 0);
  const daysInPrevMonth = prevMonthDate.getDate();
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth();

  const nextMonthDate = new Date(viewYear, viewMonth + 1, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextMonth = nextMonthDate.getMonth();

  const cells: CalendarDayCell[] = [];

  for (let i = firstDayOfWeek - 1; i >= 0; i -= 1) {
    cells.push({
      year: prevYear,
      month: prevMonth,
      day: daysInPrevMonth - i,
      isOutside: true,
    });
  }

  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      year: viewYear,
      month: viewMonth,
      day: d,
      isOutside: false,
    });
  }

  let nextDay = 1;
  while (cells.length < 42) {
    cells.push({
      year: nextYear,
      month: nextMonth,
      day: nextDay,
      isOutside: true,
    });
    nextDay += 1;
  }

  return cells;
}

export function ObsidianDatePicker({
  value,
  onChange,
  includeTime = false,
  placeholder,
  ariaLabel,
  className = '',
  triggerClassName = '',
  fullWidth = false,
  variant = 'default',
}: ObsidianDatePickerProps) {
  const parsed = useMemo(() => parseDateValue(value), [value]);

  const [open, setOpen] = useState(false);
  const [pickingMonthYear, setPickingMonthYear] = useState(false);
  const [viewYear, setViewYear] = useState<number>(
    () => parsed?.year ?? new Date().getFullYear()
  );
  const [viewMonth, setViewMonth] = useState<number>(
    () => parsed?.month ?? new Date().getMonth()
  );
  const [hourDraft, setHourDraft] = useState<string>(() =>
    parsed ? pad2(parsed.hour) : pad2(new Date().getHours())
  );
  const [minuteDraft, setMinuteDraft] = useState<string>(() =>
    parsed ? pad2(parsed.minute) : pad2(new Date().getMinutes())
  );
  const [coords, setCoords] = useState<{ top: number; left: number; flipUp: boolean } | null>(
    null
  );

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const today = useMemo(() => {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
    };
  }, [open]);

  // Sync view month/year & time drafts whenever opening or external value changes
  useEffect(() => {
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      setHourDraft(pad2(parsed.hour));
      setMinuteDraft(pad2(parsed.minute));
    } else if (open) {
      const now = new Date();
      setViewYear(now.getFullYear());
      setViewMonth(now.getMonth());
      setHourDraft(pad2(now.getHours()));
      setMinuteDraft(pad2(now.getMinutes()));
    }
  }, [parsed, open]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const estimatedHeight = includeTime ? 356 : 300;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 8;

    const spaceBelow = viewportH - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const flipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;

    const actualHeight = popoverRef.current?.offsetHeight || estimatedHeight;
    const top = flipUp
      ? Math.max(margin, rect.top - actualHeight - 6)
      : Math.min(viewportH - actualHeight - margin, rect.bottom + 6);

    const left = Math.max(
      margin,
      Math.min(rect.left, viewportW - POPOVER_WIDTH - margin)
    );

    setCoords({ top, left, flipUp });
  }, [includeTime]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, pickingMonthYear, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
      setPickingMonthYear(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        setPickingMonthYear(false);
        triggerRef.current?.focus();
      }
    };

    const handleViewportChange = () => {
      updatePosition();
    };

    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [open, updatePosition]);

  const calendarCells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const commitTime = (nextHour: number, nextMinute: number) => {
    const clampedH = Math.min(23, Math.max(0, nextHour));
    const clampedM = Math.min(59, Math.max(0, nextMinute));
    const base = parsed ?? {
      year: today.year,
      month: today.month,
      day: today.day,
      hour: clampedH,
      minute: clampedM,
    };
    onChange(formatOutputValue(base.year, base.month, base.day, true, clampedH, clampedM));
  };

  const handleSelectDay = (cell: CalendarDayCell) => {
    const h = Number.parseInt(hourDraft, 10);
    const m = Number.parseInt(minuteDraft, 10);
    const safeH = Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 0;
    const safeM = Number.isFinite(m) ? Math.min(59, Math.max(0, m)) : 0;

    onChange(
      formatOutputValue(cell.year, cell.month, cell.day, includeTime, safeH, safeM)
    );
    setViewYear(cell.year);
    setViewMonth(cell.month);

    if (!includeTime) {
      setOpen(false);
      setPickingMonthYear(false);
    }
  };

  const handleHourChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setHourDraft(digits);
    if (digits.length > 0) {
      const n = Number.parseInt(digits, 10);
      if (Number.isFinite(n) && n >= 0 && n <= 23) {
        const m = Number.parseInt(minuteDraft, 10);
        commitTime(n, Number.isFinite(m) ? m : 0);
      }
    }
  };

  const handleMinuteChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    setMinuteDraft(digits);
    if (digits.length > 0) {
      const n = Number.parseInt(digits, 10);
      if (Number.isFinite(n) && n >= 0 && n <= 59) {
        const h = Number.parseInt(hourDraft, 10);
        commitTime(Number.isFinite(h) ? h : 0, n);
      }
    }
  };

  const handleHourBlur = () => {
    const n = Number.parseInt(hourDraft, 10);
    const clamped = Number.isFinite(n) ? Math.min(23, Math.max(0, n)) : 0;
    setHourDraft(pad2(clamped));
    const m = Number.parseInt(minuteDraft, 10);
    commitTime(clamped, Number.isFinite(m) ? Math.min(59, Math.max(0, m)) : 0);
  };

  const handleMinuteBlur = () => {
    const n = Number.parseInt(minuteDraft, 10);
    const clamped = Number.isFinite(n) ? Math.min(59, Math.max(0, n)) : 0;
    setMinuteDraft(pad2(clamped));
    const h = Number.parseInt(hourDraft, 10);
    commitTime(Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 0, clamped);
  };

  const handleToday = () => {
    const now = new Date();
    const y = now.getFullYear();
    const mo = now.getMonth();
    const d = now.getDate();
    const h = now.getHours();
    const mi = now.getMinutes();

    setViewYear(y);
    setViewMonth(mo);
    setHourDraft(pad2(h));
    setMinuteDraft(pad2(mi));
    setPickingMonthYear(false);
    onChange(formatOutputValue(y, mo, d, includeTime, h, mi));

    if (!includeTime) {
      setOpen(false);
    }
  };

  const handleClear = () => {
    onChange('');
    setOpen(false);
    setPickingMonthYear(false);
  };

  const displayLabel = formatTriggerDisplay(parsed, includeTime);
  const resolvedPlaceholder =
    placeholder ?? (includeTime ? 'Select date & time' : 'Select date');

  const surfaceBg = variant === 'modal' ? 'bg-[#09090B]' : 'bg-[#16161B]';

  const popoverNode = (
    <AnimatePresence>
      {open && coords && (
        <motion.div
          ref={popoverRef}
          role="dialog"
          aria-label={ariaLabel || 'Date picker'}
          initial={{ opacity: 0, scale: 0.96, y: coords.flipUp ? 4 : -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: coords.flipUp ? 4 : -4 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: POPOVER_WIDTH,
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="z-[90] rounded-2xl bg-[#16161B] border border-white/[0.12] shadow-[0_20px_60px_rgba(0,0,0,0.85)] p-3 select-none"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-1 mb-2.5">
            <button
              type="button"
              onClick={() =>
                pickingMonthYear ? setViewYear((y) => y - 1) : shiftMonth(-1)
              }
              aria-label={pickingMonthYear ? 'Previous year' : 'Previous month'}
              className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-[#F4F4F5] hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setPickingMonthYear((v) => !v)}
              className="px-2 py-1 rounded-lg text-xs font-semibold text-[#F4F4F5] hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              {pickingMonthYear ? (
                <span className="font-num">{viewYear}</span>
              ) : (
                <>
                  {MONTH_NAMES[viewMonth]} <span className="font-num">{viewYear}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                pickingMonthYear ? setViewYear((y) => y + 1) : shiftMonth(1)
              }
              aria-label={pickingMonthYear ? 'Next year' : 'Next month'}
              className="h-7 w-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-[#F4F4F5] hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {pickingMonthYear ? (
            <div className="grid grid-cols-3 gap-1.5 py-1">
              {MONTH_SHORT.map((label, mIdx) => {
                const isActiveMonth = viewMonth === mIdx;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      setViewMonth(mIdx);
                      setPickingMonthYear(false);
                    }}
                    className={`h-8 rounded-lg text-xs transition-colors cursor-pointer ${
                      isActiveMonth
                        ? 'bg-[#F4F4F5] text-[#09090B] font-semibold'
                        : 'text-zinc-300 hover:bg-white/[0.08] hover:text-[#F4F4F5]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              {/* Weekday Header */}
              <div className="grid grid-cols-7 gap-0.5 mb-1">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className="h-6 flex items-center justify-center text-[10px] font-medium text-zinc-500"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* 7-Column Day Grid */}
              <div className="grid grid-cols-7 gap-0.5">
                {calendarCells.map((cell) => {
                  const isSelected =
                    parsed !== null &&
                    parsed.year === cell.year &&
                    parsed.month === cell.month &&
                    parsed.day === cell.day;
                  const isToday =
                    today.year === cell.year &&
                    today.month === cell.month &&
                    today.day === cell.day;

                  return (
                    <button
                      key={`${cell.year}-${cell.month}-${cell.day}`}
                      type="button"
                      onClick={() => handleSelectDay(cell)}
                      className={`h-7 w-full flex items-center justify-center rounded-lg font-num text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#F4F4F5] text-[#09090B] font-semibold'
                          : isToday
                          ? 'border border-white/25 text-[#F4F4F5] hover:bg-white/[0.08]'
                          : cell.isOutside
                          ? 'text-zinc-600 hover:bg-white/[0.08] hover:text-zinc-300'
                          : 'text-zinc-200 hover:bg-white/[0.08]'
                      }`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* Optional Time Row */}
          {includeTime && (
            <div className="mt-2.5 pt-2.5 border-t border-white/[0.07] flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                <Clock className="h-3 w-3 text-zinc-500" />
                Time
              </span>
              <div className="inline-flex items-center gap-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={hourDraft}
                  onChange={(e) => handleHourChange(e.target.value)}
                  onBlur={handleHourBlur}
                  aria-label="Hours"
                  placeholder="HH"
                  className="w-10 h-7 rounded-lg bg-[#0E0E12] border border-white/[0.10] focus:border-white/30 focus:outline-none text-center font-num text-xs text-[#F4F4F5] placeholder:text-zinc-600"
                />
                <span className="font-num text-xs text-zinc-500">:</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={2}
                  value={minuteDraft}
                  onChange={(e) => handleMinuteChange(e.target.value)}
                  onBlur={handleMinuteBlur}
                  aria-label="Minutes"
                  placeholder="MM"
                  className="w-10 h-7 rounded-lg bg-[#0E0E12] border border-white/[0.10] focus:border-white/30 focus:outline-none text-center font-num text-xs text-[#F4F4F5] placeholder:text-zinc-600"
                />
              </div>
            </div>
          )}

          {/* Footer Row */}
          <div className="mt-2.5 pt-2 border-t border-white/[0.07] flex items-center justify-between">
            <button
              type="button"
              onClick={handleClear}
              className="px-1.5 py-0.5 rounded-md text-[11px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="px-1.5 py-0.5 rounded-md text-[11px] font-medium text-zinc-200 hover:text-white transition-colors cursor-pointer"
            >
              Today
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div className={`relative ${fullWidth ? 'w-full' : 'inline-block'} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (!next) setPickingMonthYear(false);
            return next;
          });
        }}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`${
          fullWidth ? 'w-full' : ''
        } inline-flex items-center justify-between gap-2 ${surfaceBg} border ${
          open ? 'border-white/25' : 'border-white/[0.10] hover:border-white/[0.18]'
        } rounded-xl px-3 py-2 font-num text-xs transition-colors focus:outline-none focus:border-white/25 cursor-pointer ${triggerClassName}`}
      >
        <span className={`truncate ${displayLabel ? 'text-[#F4F4F5]' : 'text-zinc-500'}`}>
          {displayLabel || resolvedPlaceholder}
        </span>
        <Calendar className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
      </button>

      {typeof document !== 'undefined' && createPortal(popoverNode, document.body)}
    </div>
  );
}
