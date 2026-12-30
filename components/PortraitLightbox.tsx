'use client';

import { useEffect, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, X, Check, User } from 'lucide-react';

export interface LightboxItem {
  id: string;
  label: string;
  imageUrl: string;
  secondaryImageUrl?: string;
  subtitle?: string;
  isSelected?: boolean;
  slotLabel?: string;
}

interface PortraitLightboxProps {
  items: LightboxItem[];
  activeIndex: number | null;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
  onAction?: (item: LightboxItem, index: number) => void;
  actionLabel?: (item: LightboxItem) => string;
  actionDisabled?: (item: LightboxItem) => boolean;
}

export function PortraitLightbox({
  items,
  activeIndex,
  onChangeIndex,
  onClose,
  onAction,
  actionLabel,
  actionDisabled,
}: PortraitLightboxProps) {
  const [showFullFighter, setShowFullFighter] = useState(false);
  const [failedSecondaryUrls, setFailedSecondaryUrls] = useState<Record<string, boolean>>({});

  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < items.length;
  const item = isOpen ? items[activeIndex] : null;
  const total = items.length;

  const goPrev = useCallback(() => {
    if (!isOpen || total <= 1) return;
    setShowFullFighter(false);
    onChangeIndex((activeIndex - 1 + total) % total);
  }, [activeIndex, isOpen, onChangeIndex, total]);

  const goNext = useCallback(() => {
    if (!isOpen || total <= 1) return;
    setShowFullFighter(false);
    onChangeIndex((activeIndex + 1) % total);
  }, [activeIndex, isOpen, onChangeIndex, total]);

  const handleClose = useCallback(() => {
    setShowFullFighter(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      } else if (e.key === 'Enter' && onAction && item) {
        const tag = (document.activeElement?.tagName || '').toUpperCase();
        if (tag !== 'BUTTON' && tag !== 'A') {
          if (!actionDisabled || !actionDisabled(item)) {
            e.preventDefault();
            onAction(item, activeIndex);
          }
        }
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [actionDisabled, activeIndex, goNext, goPrev, handleClose, isOpen, item, onAction]);

  if (!isOpen || !item) return null;

  const hasSecondary =
    Boolean(item.secondaryImageUrl) && !failedSecondaryUrls[item.secondaryImageUrl as string];
  const showingSecondary = showFullFighter && hasSecondary;
  const displayedUrl = showingSecondary ? (item.secondaryImageUrl as string) : item.imageUrl;
  const isDisabled = actionDisabled ? actionDisabled(item) : false;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/92 backdrop-blur-sm p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${item.label} enlarged preview`}
      onClick={handleClose}
    >
      {/* Close button */}
      <button
        type="button"
        onClick={handleClose}
        aria-label="Close enlarged preview"
        className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 flex h-11 w-11 items-center justify-center rounded-lg border-2 border-white/80 bg-zinc-950/90 text-white transition hover:border-amber-400 hover:bg-amber-400 hover:text-black cursor-pointer"
      >
        <X className="h-6 w-6" strokeWidth={2.75} />
      </button>

      {/* Main modal stage */}
      <div
        className="relative flex w-full max-w-3xl flex-col items-center gap-4 sm:gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top counter + view switch */}
        <div className="flex w-full max-w-[480px] items-center justify-between px-1">
          <span className="font-arcade text-lg sm:text-xl font-black italic tracking-wider text-amber-400">
            {activeIndex + 1} / {total}
          </span>
          {hasSecondary && (
            <button
              type="button"
              onClick={() => setShowFullFighter((prev) => !prev)}
              className="flex items-center gap-1.5 rounded-md border-2 border-white/70 bg-zinc-900 px-3 py-1 text-[11px] font-black uppercase tracking-widest text-white transition hover:border-amber-400 hover:text-amber-300 cursor-pointer"
            >
              <User className="h-3.5 w-3.5" />
              {showingSecondary ? 'Show Portrait' : 'Show Full Fighter'}
            </button>
          )}
        </div>

        {/* Arrow + Portrait Stage */}
        <div className="relative flex w-full items-center justify-center gap-3 sm:gap-6">
          <button
            type="button"
            onClick={goPrev}
            disabled={total <= 1}
            aria-label="Previous image"
            className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-xl border-[3px] border-white bg-zinc-950/90 text-white shadow-[0_6px_20px_rgba(0,0,0,0.85)] transition hover:scale-105 hover:border-amber-400 hover:bg-amber-400 hover:text-black active:scale-95 disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
          >
            <ChevronLeft className="h-7 w-7 sm:h-8 sm:w-8" strokeWidth={3} />
          </button>

          {/* Enlarged arcade frame */}
          <div
            className={`relative w-full max-w-[300px] sm:max-w-[430px] aspect-square overflow-hidden rounded-2xl border-[6px] bg-gradient-to-b from-zinc-900 via-black to-zinc-950 shadow-[0_18px_50px_rgba(0,0,0,0.95)] transition-colors ${
              item.isSelected
                ? 'border-amber-400 ring-4 ring-red-600/80'
                : 'border-white'
            }`}
          >
            <img
              key={`${item.id}-${showingSecondary ? 'full' : 'port'}`}
              src={displayedUrl}
              alt={item.label}
              onError={() => {
                if (showingSecondary && item.secondaryImageUrl) {
                  setFailedSecondaryUrls((prev) => ({
                    ...prev,
                    [item.secondaryImageUrl as string]: true,
                  }));
                  setShowFullFighter(false);
                }
              }}
              className={`h-full w-full ${
                showingSecondary ? 'object-contain p-3' : 'object-cover object-top'
              }`}
            />

            {item.slotLabel && (
              <div className="absolute top-3 left-3 rounded-md border-2 border-black bg-amber-400 px-2.5 py-0.5 font-arcade text-sm sm:text-base font-black italic uppercase tracking-wider text-black shadow">
                {item.slotLabel}
              </div>
            )}

            {item.isSelected && !item.slotLabel && (
              <div className="absolute top-3 left-3 flex items-center gap-1 rounded-md border-2 border-black bg-amber-400 px-2.5 py-0.5 font-arcade text-sm font-black italic uppercase tracking-wider text-black shadow">
                <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
                Selected
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={goNext}
            disabled={total <= 1}
            aria-label="Next image"
            className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-xl border-[3px] border-white bg-zinc-950/90 text-white shadow-[0_6px_20px_rgba(0,0,0,0.85)] transition hover:scale-105 hover:border-amber-400 hover:bg-amber-400 hover:text-black active:scale-95 disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
          >
            <ChevronRight className="h-7 w-7 sm:h-8 sm:w-8" strokeWidth={3} />
          </button>
        </div>

        {/* Name + Subtitle + Action */}
        <div className="flex flex-col items-center gap-3 text-center">
          <div>
            <h3 className="font-arcade text-3xl sm:text-4xl font-black italic uppercase tracking-wider text-transparent bg-clip-text bg-gradient-to-b from-yellow-300 via-amber-400 to-red-600 drop-shadow-[0_3px_8px_rgba(0,0,0,0.9)]">
              {item.label}
            </h3>
            {item.subtitle && (
              <p className="mt-0.5 text-[11px] font-bold uppercase tracking-[0.22em] text-zinc-400">
                {item.subtitle}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {onAction && actionLabel && (
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => onAction(item, activeIndex)}
                className={`rounded-lg border-[3px] px-7 py-2.5 font-arcade text-lg sm:text-xl font-black italic uppercase tracking-wider shadow-[0_6px_18px_rgba(0,0,0,0.7)] transition active:scale-95 disabled:opacity-35 disabled:pointer-events-none cursor-pointer ${
                  item.isSelected
                    ? 'border-white bg-zinc-900 text-white hover:bg-zinc-800'
                    : 'border-amber-300 bg-gradient-to-b from-amber-400 via-orange-500 to-red-600 text-black hover:brightness-110'
                }`}
              >
                {actionLabel(item)}
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg border-2 border-zinc-600 bg-zinc-950 px-5 py-2.5 text-xs font-black uppercase tracking-widest text-zinc-300 transition hover:border-white hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>

          <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-zinc-500">
            Use ← / → arrows to browse · Esc to close
          </p>
        </div>
      </div>
    </div>
  );
}
