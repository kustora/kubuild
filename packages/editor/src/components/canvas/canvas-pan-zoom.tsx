import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Maximize, Columns3, Hand, MousePointer } from 'lucide-react';

export interface CanvasPanZoomState {
  pan: { x: number; y: number };
  zoom: number;
  isPanning: boolean;
  isSpacePressed: boolean;
}

export interface CanvasZoomToolbarProps {
  zoom: number;
  onZoomChange: (newZoom: number) => void;
  onReset: () => void;
  onFit?: () => void;
  className?: string;
  /** Active navigation tool mode: 'select' (V) or 'hand' (H) */
  toolMode?: 'select' | 'hand';
  /** Callback when user changes navigation tool mode */
  onToolModeChange?: (mode: 'select' | 'hand') => void;
  /** Whether multi-device side-by-side preview mode is active (STORA-143) */
  multiDeviceMode?: boolean;
  /** Callback to toggle multi-device preview mode (STORA-143) */
  onToggleMultiDevice?: () => void;
  /** Simplified compact mode for Simple Editor Mode */
  compact?: boolean;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2.0;

export function clampZoom(val: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(val * 100) / 100));
}

/**
 * Zoom Presets Toolbar (STORA-131).
 * Supports presets (50%, 75%, 100%, 150%, Fit) and step in/out buttons.
 */
export const CanvasZoomToolbar: React.FC<CanvasZoomToolbarProps> = ({
  zoom,
  onZoomChange,
  onReset,
  onFit,
  className = '',
  toolMode = 'select',
  onToolModeChange,
  multiDeviceMode = false,
  onToggleMultiDevice,
  compact = false,
}) => {
  const percentage = Math.round(zoom * 100);

  const handleStepZoom = (delta: number) => {
    onZoomChange(clampZoom(zoom + delta));
  };

  return (
    <div
      data-testid="canvas-zoom-toolbar"
      className={`flex items-center gap-1 bg-white/95 backdrop-blur-xs border border-slate-200 shadow-md rounded-lg p-1 text-slate-700 text-xs select-none z-40 ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Tool Mode: Select (V) / Hand (H) */}
      {!compact && onToolModeChange && (
        <>
          <div className="flex items-center bg-slate-100 rounded-md p-0.5">
            <button
              type="button"
              data-testid="tool-select-btn"
              title="Select / Move Elements (V)"
              onClick={() => onToolModeChange('select')}
              className={`p-1 rounded transition cursor-pointer ${
                toolMode === 'select'
                  ? 'bg-white text-blue-600 shadow-2xs font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <MousePointer className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="tool-hand-btn"
              title="Hand Tool / Pan Canvas (H or Hold Space)"
              onClick={() => onToolModeChange('hand')}
              className={`p-1 rounded transition cursor-pointer ${
                toolMode === 'hand'
                  ? 'bg-white text-blue-600 shadow-2xs font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="w-[1px] h-3.5 bg-slate-200 mx-0.5" />
        </>
      )}
      {/* Zoom Out Button */}
      <button
        type="button"
        data-testid="zoom-out-btn"
        title="Zoom Out (Cmd -)"
        onClick={() => handleStepZoom(-0.1)}
        disabled={zoom <= MIN_ZOOM}
        className="p-1 hover:bg-slate-100 disabled:opacity-40 rounded transition"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>

      {/* Zoom Level Display */}
      <span
        data-testid="zoom-level-display"
        className="px-1.5 min-w-[42px] text-center font-mono font-medium text-slate-800"
      >
        {`${percentage}%`}
      </span>

      {/* Zoom In Button */}
      <button
        type="button"
        data-testid="zoom-in-btn"
        title="Zoom In (Cmd +)"
        onClick={() => handleStepZoom(0.1)}
        disabled={zoom >= MAX_ZOOM}
        className="p-1 hover:bg-slate-100 disabled:opacity-40 rounded transition"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>

      {!compact && (
        <>
          <div className="w-[1px] h-3.5 bg-slate-200 mx-0.5" />

          {/* Presets */}
          <button
            type="button"
            data-testid="zoom-preset-50"
            title="50%"
            onClick={() => onZoomChange(0.5)}
            className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition ${
              percentage === 50 ? 'bg-blue-50 text-blue-600 font-semibold' : 'hover:bg-slate-100'
            }`}
          >
            50%
          </button>
          <button
            type="button"
            data-testid="zoom-preset-75"
            title="75%"
            onClick={() => onZoomChange(0.75)}
            className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition ${
              percentage === 75 ? 'bg-blue-50 text-blue-600 font-semibold' : 'hover:bg-slate-100'
            }`}
          >
            75%
          </button>
          <button
            type="button"
            data-testid="zoom-preset-100"
            title="100%"
            onClick={() => onZoomChange(1.0)}
            className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition ${
              percentage === 100 ? 'bg-blue-50 text-blue-600 font-semibold' : 'hover:bg-slate-100'
            }`}
          >
            100%
          </button>
          <button
            type="button"
            data-testid="zoom-preset-150"
            title="150%"
            onClick={() => onZoomChange(1.5)}
            className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition ${
              percentage === 150 ? 'bg-blue-50 text-blue-600 font-semibold' : 'hover:bg-slate-100'
            }`}
          >
            150%
          </button>
        </>
      )}

      <div className="w-[1px] h-3.5 bg-slate-200 mx-0.5" />

      {/* Reset Button */}
      <button
        type="button"
        data-testid="zoom-reset-btn"
        title="Reset Zoom (100%)"
        onClick={onReset}
        className="p-1 hover:bg-slate-100 rounded transition"
      >
        <RotateCcw className="w-3.5 h-3.5" />
      </button>

      {/* Fit to Viewport Button */}
      {onFit && (
        <button
          type="button"
          data-testid="zoom-fit-btn"
          title="Fit Canvas"
          onClick={onFit}
          className="p-1 hover:bg-slate-100 rounded transition text-blue-600"
        >
          <Maximize className="w-3.5 h-3.5" />
        </button>
      )}

      {/* STORA-143: Side-by-Side Multi-Device Preview Toggle */}
      {!compact && onToggleMultiDevice && (
        <>
          <div className="w-[1px] h-3.5 bg-slate-200 mx-0.5" />
          <button
            type="button"
            data-testid="toggle-multi-device-btn"
            title={multiDeviceMode ? 'Exit Multi-Device Preview' : 'Side-by-Side Multi-Device Preview (Desktop, Tablet, Mobile)'}
            onClick={onToggleMultiDevice}
            className={`p-1 rounded transition flex items-center gap-1 ${
              multiDeviceMode
                ? 'bg-blue-600 text-white font-semibold shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            <span className="text-[10px] hidden sm:inline">Devices</span>
          </button>
        </>
      )}
    </div>
  );
};

/**
 * How the canvas moves (STORA-676). `'free'` is the Figma-style infinite canvas: pan in any
 * direction with the wheel, hand tool, held Space or middle-click. `'scroll'` behaves like a
 * web page editor: the page stays centered and only scrolls vertically, within its bounds.
 */
export type CanvasNavigation = 'free' | 'scroll';

export type PanPoint = { x: number; y: number };

export interface ScrollViewportBounds {
  containerWidth: number;
  containerHeight: number;
  /** Artboard (page) width in unscaled canvas px. */
  contentWidth: number;
  /** Artboard height including its header, in unscaled canvas px. */
  contentHeight: number;
  /** Where the artboard starts on the canvas surface (unscaled px). */
  offsetX: number;
  offsetY: number;
  /** Empty space kept below the artboard when scrolled to the bottom (unscaled px). */
  bottomPadding: number;
}

/** Screen margin kept on each side of the page when fitting it to a narrow canvas. */
export const SCROLL_FIT_MARGIN = 24;
const SCROLL_MIN_ZOOM = 0.1;

/** Zoom at which the page fits the canvas width; never above 100%. */
export function computeScrollFitZoom(containerWidth: number, contentWidth: number): number {
  if (containerWidth <= 0 || contentWidth <= 0) return 1;
  const fit = (containerWidth - SCROLL_FIT_MARGIN * 2) / contentWidth;
  return Math.max(SCROLL_MIN_ZOOM, Math.min(1, Math.floor(fit * 100) / 100));
}

/**
 * Pan for `'scroll'` navigation: horizontally centered on the page, vertically between the
 * top of the surface and the bottom of the page. A page shorter than the canvas stays at top.
 */
export function constrainScrollPan(pan: PanPoint, zoom: number, bounds: ScrollViewportBounds): PanPoint {
  const { containerWidth, containerHeight, contentWidth, contentHeight, offsetX, offsetY, bottomPadding } = bounds;
  if (containerWidth <= 0 || containerHeight <= 0) return pan;
  const x = Math.round(containerWidth / 2 - (offsetX + contentWidth / 2) * zoom);
  const contentBottom = (offsetY + contentHeight + bottomPadding) * zoom;
  const minY = Math.min(0, Math.round(containerHeight - contentBottom));
  const y = Math.max(minY, Math.min(0, Math.round(pan.y)));
  return x === pan.x && y === pan.y ? pan : { x, y };
}

export interface UseCanvasPanZoomOptions {
  containerRef: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
  /**
   * Keep wheel / trackpad panning (and Cmd/Ctrl+wheel zoom) on while `enabled` is off. The
   * canvas preview uses it so the page can still be scrolled through, which scroll-linked
   * effects need.
   */
  wheelEnabled?: boolean;
  /**
   * `'scroll'` (STORA-676): vertical wheel/drag only, no hand tool, Space or middle-click
   * panning. Pair it with `constrainPan` to keep the page in view. Default `'free'`.
   */
  navigation?: CanvasNavigation;
  /** Cmd/Ctrl+wheel and pinch zoom. Default true. */
  allowZoom?: boolean;
  /**
   * Applied to every pan update (gestures and `setPan`), and again whenever the function
   * itself changes, e.g. after the canvas or page is resized.
   */
  constrainPan?: (pan: PanPoint, zoom: number) => PanPoint;
}

/**
 * Hook for Canvas Pan (Trackpad swipe, Hand tool, Space+Drag, Middle-click) & Zoom (Cmd/Ctrl + Wheel) (STORA-130, STORA-131).
 */
export function useCanvasPanZoom({
  containerRef,
  enabled = true,
  wheelEnabled = false,
  navigation = 'free',
  allowZoom = true,
  constrainPan,
}: UseCanvasPanZoomOptions) {
  const isScroll = navigation === 'scroll';
  const [rawPan, setRawPan] = useState<PanPoint>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1.0);

  const constrainRef = useRef(constrainPan);
  constrainRef.current = constrainPan;
  const constrain = useCallback(
    (next: PanPoint, atZoom: number): PanPoint => (constrainRef.current ? constrainRef.current(next, atZoom) : next),
    [],
  );
  // Every pan update goes through the constraint, so a gesture can never leave the bounds.
  const setPan = useCallback(
    (next: PanPoint | ((prev: PanPoint) => PanPoint)) => {
      setRawPan((prev) => constrain(typeof next === 'function' ? next(prev) : next, zoomRef.current));
    },
    [constrain],
  );
  const pan = rawPan;
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [isSpacePressed, setIsSpacePressed] = useState<boolean>(false);
  const [toolMode, setToolMode] = useState<'select' | 'hand'>('select');

  const panRef = useRef(pan);
  panRef.current = pan;

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const toolModeRef = useRef(toolMode);
  toolModeRef.current = toolMode;

  const isSpacePressedRef = useRef(isSpacePressed);
  isSpacePressedRef.current = isSpacePressed;

  const dragStartRef = useRef<{ startX: number; startY: number; initialPanX: number; initialPanY: number } | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  // Re-apply the constraint when it or the zoom changes (canvas/page resized, zoomed).
  useEffect(() => {
    setRawPan((prev) => constrain(prev, zoom));
  }, [constrain, constrainPan, zoom]);

  // Keyboard Space listener for Pan mode + H/V shortcuts (STORA-130). Scroll navigation has no
  // free panning, so neither the hand tool nor held Space apply there.
  useEffect(() => {
    if (!enabled || isScroll) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        setIsSpacePressed(true);
      } else if ((e.key === 'h' || e.key === 'H') && !e.metaKey && !e.ctrlKey) {
        setToolMode('hand');
      } else if ((e.key === 'v' || e.key === 'V') && !e.metaKey && !e.ctrlKey) {
        setToolMode('select');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [enabled, isScroll]);

  // Wheel listener for Zoom (Cmd/Ctrl + Wheel or Pinch) & Pan (Trackpad two-finger swipe or standard mouse wheel)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !(enabled || wheelEnabled)) return;

    const onWheel = (e: WheelEvent) => {
      // 1. Zoom with Cmd / Ctrl or pinch gesture (ctrlKey is true on trackpad pinch)
      if (e.metaKey || e.ctrlKey) {
        e.preventDefault();
        if (!allowZoom) return;
        const rect = container.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const currentZoom = zoomRef.current;
        const currentPan = panRef.current;

        const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;
        const nextZoom = clampZoom(currentZoom * zoomFactor);

        if (nextZoom !== currentZoom) {
          // Centered zoom formula relative to (0,0) transform-origin
          const newPanX = mouseX - (mouseX - currentPan.x) * (nextZoom / currentZoom);
          const newPanY = mouseY - (mouseY - currentPan.y) * (nextZoom / currentZoom);

          zoomRef.current = nextZoom;
          setZoom(nextZoom);
          setPan({ x: Math.round(newPanX), y: Math.round(newPanY) });
        }
      } else {
        // 2. Pan with Trackpad two-finger swipe or mouse wheel (Figma style); scroll
        // navigation only moves vertically.
        e.preventDefault();
        const dx = isScroll ? 0 : e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        const dy = isScroll ? e.deltaY : e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
        setPan((prev) => ({
          x: Math.round(prev.x - dx),
          y: Math.round(prev.y - dy),
        }));
      }
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [containerRef, enabled, wheelEnabled, allowZoom, isScroll, setPan]);

  const rafPanRef = useRef<number | null>(null);
  const pendingPanRef = useRef<{ x: number; y: number } | null>(null);

  // Native touch gestures for Pinch-to-Zoom and Two-Finger Pan on mobile touch screens
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !enabled) return;

    let touchStartDistance = 0;
    let touchStartZoom = 1.0;
    let touchStartPan = { x: 0, y: 0 };
    let touchStartMid = { x: 0, y: 0 };
    let isPinching = false;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        // A second finger just landed — surrender any single-finger pan drag
        // that may have started on the first finger's pointerdown, otherwise
        // both gesture systems fight over pan/zoom state from mismatched baselines.
        activePointerIdRef.current = null;
        dragStartRef.current = null;
        pendingPanRef.current = null;
        if (rafPanRef.current !== null) {
          cancelAnimationFrame(rafPanRef.current);
          rafPanRef.current = null;
        }

        const t1 = e.touches[0];
        const t2 = e.touches[1];
        touchStartDistance = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        touchStartZoom = zoomRef.current;
        touchStartPan = { ...panRef.current };
        touchStartMid = {
          x: (t1.clientX + t2.clientX) / 2,
          y: (t1.clientY + t2.clientY) / 2,
        };
        isPinching = true;
        setIsPanning(true);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && isPinching && touchStartDistance > 0) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const currentDistance = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const scale = currentDistance / touchStartDistance;
        const nextZoom = allowZoom ? clampZoom(touchStartZoom * scale) : touchStartZoom;

        const currentMidX = (t1.clientX + t2.clientX) / 2;
        const currentMidY = (t1.clientY + t2.clientY) / 2;

        const rect = container.getBoundingClientRect();
        const midContainerX = touchStartMid.x - rect.left;
        const midContainerY = touchStartMid.y - rect.top;

        const newPanX = isScroll
          ? touchStartPan.x
          : midContainerX - (midContainerX - touchStartPan.x) * (nextZoom / touchStartZoom) +
            (currentMidX - touchStartMid.x);
        const newPanY =
          midContainerY - (midContainerY - touchStartPan.y) * (nextZoom / touchStartZoom) +
          (currentMidY - touchStartMid.y);

        if (rafPanRef.current === null) {
          rafPanRef.current = requestAnimationFrame(() => {
            zoomRef.current = nextZoom;
            setZoom(nextZoom);
            setPan({ x: Math.round(newPanX), y: Math.round(newPanY) });
            rafPanRef.current = null;
          });
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (isPinching && e.touches.length < 2) {
        isPinching = false;
        touchStartDistance = 0;
        setIsPanning(false);
      }
    };

    container.addEventListener('touchstart', onTouchStart, { passive: false });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: false });
    container.addEventListener('touchcancel', onTouchEnd, { passive: false });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [containerRef, enabled, allowZoom, isScroll, setPan]);

  // Pointer event handlers for panning
  const handlePointerDown = useCallback(
    (e: React.PointerEvent, forcePan = false) => {
      if (!enabled) return;
      // Space + left click OR middle click (button 1) OR hand tool mode with left click / touch OR forcePan
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      // Ignore non-primary touch pointers (a second/third finger landing) so they
      // never hijack or restart the single-finger drag baseline — the two-finger
      // pinch effect above takes over once a second touch is detected.
      if (isTouch && e.isPrimary === false) return;
      // Scroll navigation: only drag-to-scroll on the canvas background / by touch (forcePan).
      const isMiddleClick = !isScroll && e.button === 1;
      const isSpacePan = !isScroll && isSpacePressedRef.current && e.button === 0;
      const isHandMode = !isScroll && toolModeRef.current === 'hand' && (e.button === 0 || isTouch);

      if (forcePan || isMiddleClick || isSpacePan || isHandMode) {
        e.preventDefault();
        e.stopPropagation();
        setIsPanning(true);
        activePointerIdRef.current = e.pointerId;
        dragStartRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          initialPanX: panRef.current.x,
          initialPanY: panRef.current.y,
        };
      }
    },
    [enabled, isScroll],
  );

  const handlePointerMove = useCallback((e: PointerEvent) => {
    const drag = dragStartRef.current;
    if (!drag) return;
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;

    const deltaX = isScroll ? 0 : e.clientX - drag.startX;
    const deltaY = e.clientY - drag.startY;

    pendingPanRef.current = {
      x: Math.round(drag.initialPanX + deltaX),
      y: Math.round(drag.initialPanY + deltaY),
    };

    if (rafPanRef.current === null) {
      rafPanRef.current = requestAnimationFrame(() => {
        if (pendingPanRef.current) {
          setPan(pendingPanRef.current);
        }
        rafPanRef.current = null;
      });
    }
  }, [isScroll, setPan]);

  const handlePointerUp = useCallback((e: PointerEvent) => {
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
    if (rafPanRef.current !== null) {
      cancelAnimationFrame(rafPanRef.current);
      rafPanRef.current = null;
    }
    if (pendingPanRef.current) {
      setPan(pendingPanRef.current);
      pendingPanRef.current = null;
    }
    activePointerIdRef.current = null;
    if (dragStartRef.current) {
      dragStartRef.current = null;
      setIsPanning(false);
    }
  }, [setPan]);

  useEffect(() => {
    if (isPanning) {
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      return () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        if (rafPanRef.current !== null) {
          cancelAnimationFrame(rafPanRef.current);
          rafPanRef.current = null;
        }
      };
    }
  }, [isPanning, handlePointerMove, handlePointerUp]);

  const resetPanZoom = useCallback(() => {
    zoomRef.current = 1.0;
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
  }, [setPan]);

  const fitPanZoom = useCallback(() => {
    zoomRef.current = 1.0;
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
  }, [setPan]);

  const cursorStyle = isPanning
    ? 'grabbing'
    : isSpacePressed || toolMode === 'hand'
    ? 'grab'
    : undefined;

  return {
    pan,
    setPan,
    zoom,
    setZoom,
    isPanning,
    isSpacePressed,
    toolMode,
    setToolMode,
    cursorStyle,
    handlePointerDown,
    resetPanZoom,
    fitPanZoom,
  };
}
