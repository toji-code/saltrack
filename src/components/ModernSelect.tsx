import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ModernSelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

interface ModernSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly ModernSelectOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}

export interface PopoverPlacement {
  top: number;
  left: number;
  width: number;
  flippedUp: boolean;
}

/**
 * Pure viewport-aware positioning helper for ModernSelect popovers.
 * Flips upward when insufficient space remains below the trigger.
 */
export function computeSelectPlacement(
  triggerRect: { top: number; bottom: number; left: number; width: number },
  viewportHeight: number,
  popoverEstimatedHeight = 240,
): PopoverPlacement {
  const spaceBelow = viewportHeight - triggerRect.bottom;
  const shouldFlip = spaceBelow < popoverEstimatedHeight && triggerRect.top > spaceBelow;
  return {
    top: shouldFlip ? Math.max(8, triggerRect.top - popoverEstimatedHeight - 4) : triggerRect.bottom + 4,
    left: Math.max(8, triggerRect.left),
    width: Math.max(140, triggerRect.width),
    flippedUp: shouldFlip,
  };
}

export function ModernSelect({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  ariaLabel,
  disabled = false,
  className = '',
  size = 'md',
}: ModernSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [placement, setPlacement] = useState<PopoverPlacement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((opt) => opt.value === value) ?? null;

  // Synchronous positioning before paint to prevent (0,0) flash
  useLayoutEffect(() => {
    if (!open || !triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const estimatedHeight = Math.min(260, Math.max(44, options.length * 36 + 8));
    setPlacement(computeSelectPlacement(rect, window.innerHeight, estimatedHeight));
    const selectedIdx = options.findIndex((o) => o.value === value);
    setHighlightIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [open, options, value]);

  // Outside click & resize dismiss
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const handleSelect = (opt: ModernSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const candidate = options[highlightIndex];
      if (candidate) handleSelect(candidate);
    }
  };

  const padClass = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={handleKeyDown}
        className={`inline-flex items-center justify-between gap-2 rounded-lg border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 ${padClass} ${className}`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: open ? 'var(--accent)' : 'var(--border-color)',
          color: 'var(--text-primary)',
        }}
      >
        <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 select-none transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-secondary)' }}
        />
      </button>

      {open && placement && (
        <div
          ref={popoverRef}
          role="listbox"
          className="fixed z-50 max-h-64 overflow-y-auto rounded-xl border p-1 shadow-xl"
          style={{
            top: placement.top,
            left: placement.left,
            width: placement.width,
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
            color: 'var(--text-primary)',
          }}
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightIndex;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                onMouseEnter={() => setHighlightIndex(idx)}
                onClick={() => handleSelect(opt)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors disabled:opacity-40"
                style={{
                  backgroundColor: isHighlighted ? 'var(--bg-subtle)' : 'transparent',
                  fontWeight: isSelected ? 700 : 500,
                }}
              >
                <div className="min-w-0">
                  <div className="truncate">{opt.label}</div>
                  {opt.description && (
                    <div className="truncate text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                      {opt.description}
                    </div>
                  )}
                </div>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent)' }} />}
              </button>
            );
          })}
          {options.length === 0 && (
            <div className="px-2.5 py-3 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
              No options available
            </div>
          )}
        </div>
      )}
    </>
  );
}
