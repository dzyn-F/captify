import React, { useState } from 'react';

interface ResizeHandleProps {
  orientation: 'vertical' | 'horizontal';
  currentSize: number;
  minSize: number;
  maxSize: number;
  invertDelta?: boolean;
  label: string;
  onResize: (nextSize: number) => void;
  onReset: () => void;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  orientation,
  currentSize,
  minSize,
  maxSize,
  invertDelta = false,
  label,
  onResize,
  onReset,
}) => {
  const [isDragging, setIsDragging] = useState(false);

  const isVertical = orientation === 'vertical';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const startCoord = isVertical ? e.clientX : e.clientY;
    const startSize = currentSize;
    setIsDragging(true);

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = isVertical ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';

    const handleMove = (moveEvent: PointerEvent) => {
      const currentCoord = isVertical ? moveEvent.clientX : moveEvent.clientY;
      const rawDelta = currentCoord - startCoord;
      const signedDelta = invertDelta ? -rawDelta : rawDelta;
      const clamped = Math.max(minSize, Math.min(maxSize, startSize + signedDelta));
      onResize(clamped);
    };

    const handleUp = () => {
      setIsDragging(false);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 24 : 12;
    if (isVertical) {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onResize(
          Math.max(minSize, Math.min(maxSize, currentSize + (invertDelta ? -step : step)))
        );
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onResize(
          Math.max(minSize, Math.min(maxSize, currentSize + (invertDelta ? step : -step)))
        );
      }
    } else {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        onResize(
          Math.max(minSize, Math.min(maxSize, currentSize + (invertDelta ? step : -step)))
        );
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onResize(
          Math.max(minSize, Math.min(maxSize, currentSize + (invertDelta ? -step : step)))
        );
      }
    }
    if (e.key === 'Home') {
      e.preventDefault();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      aria-valuenow={Math.round(currentSize)}
      title="Drag to resize · Double-click to reset"
      onPointerDown={handlePointerDown}
      onDoubleClick={onReset}
      onKeyDown={handleKeyDown}
      className={`group relative shrink-0 flex items-center justify-center select-none touch-none focus-visible:outline-none transition-colors ${
        isVertical
          ? 'w-1.5 h-full cursor-col-resize bg-[#0B0E14]'
          : 'h-1.5 w-full cursor-row-resize bg-[#0B0E14]'
      }`}
    >
      {/* Continuous Hairline Border */}
      <div
        className={`transition-colors ${
          isVertical ? 'w-px h-full' : 'h-px w-full'
        } ${
          isDragging
            ? 'bg-[#6366F1]'
            : 'bg-[#1E2433] group-hover:bg-[#6366F1]/80 group-focus-visible:bg-[#6366F1]'
        }`}
      />

      {/* Centered Grip Pill */}
      <div
        className={`absolute rounded-full transition-all pointer-events-none ${
          isVertical ? 'w-1 h-8' : 'h-1 w-8'
        } ${
          isDragging
            ? 'bg-[#818CF8] opacity-100 scale-110'
            : 'bg-slate-600/80 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
        }`}
      />
    </div>
  );
};
