// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React, { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { createBlankDocument } from '@kubuild/core';
import { createDefaultComponentRegistry } from '@kubuild/components';
import { EditorCanvas, type EditorPageItem } from '../src/components/canvas/canvas';
import {
  computeScrollFitZoom,
  constrainScrollPan,
  useCanvasPanZoom,
  type CanvasNavigation,
  type PanPoint,
  type ScrollViewportBounds,
} from '../src/components/canvas/canvas-pan-zoom';
import { resolveEditorConfig } from '../src/config';
import { useEditorStore } from '../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bounds: ScrollViewportBounds = {
  containerWidth: 1000,
  containerHeight: 600,
  contentWidth: 800,
  contentHeight: 2000,
  offsetX: 48,
  offsetY: 48,
  bottomPadding: 48,
};

describe('scroll navigation math (STORA-676)', () => {
  it('fits a page wider than the canvas, never zooming in past 100%', () => {
    expect(computeScrollFitZoom(1000, 1440)).toBe(0.66); // (1000 - 48) / 1440 = 0.661…
    expect(computeScrollFitZoom(1600, 1200)).toBe(1);
    expect(computeScrollFitZoom(0, 1200)).toBe(1);
    expect(computeScrollFitZoom(100, 5000)).toBe(0.1);
  });

  it('centers horizontally and clamps vertical scroll to the page', () => {
    // Center: 1000/2 - (48 + 400) * 1 = 52, whatever x was asked for.
    expect(constrainScrollPan({ x: -999, y: 0 }, 1, bounds)).toEqual({ x: 52, y: 0 });
    // Can't scroll above the top...
    expect(constrainScrollPan({ x: 52, y: 300 }, 1, bounds).y).toBe(0);
    // ...or past the bottom: 600 - (48 + 2000 + 48) = -1496.
    expect(constrainScrollPan({ x: 52, y: -5000 }, 1, bounds).y).toBe(-1496);
    expect(constrainScrollPan({ x: 52, y: -700 }, 1, bounds).y).toBe(-700);
    // Scaled: bottom limit follows the zoom.
    expect(constrainScrollPan({ x: 0, y: -5000 }, 0.5, bounds)).toEqual({ x: 276, y: -448 });
  });

  it('keeps a page shorter than the canvas at the top', () => {
    expect(constrainScrollPan({ x: 0, y: -200 }, 1, { ...bounds, contentHeight: 300 }).y).toBe(0);
  });

  it('returns the same object when nothing changes, and leaves pan alone before layout', () => {
    const pan = { x: 52, y: -10 };
    expect(constrainScrollPan(pan, 1, bounds)).toBe(pan);
    const before = { x: 5, y: 5 };
    expect(constrainScrollPan(before, 1, { ...bounds, containerWidth: 0 })).toBe(before);
  });
});

describe('canvas navigation config', () => {
  it('defaults to free navigation with zoom', () => {
    expect(resolveEditorConfig({}).canvas).toMatchObject({ navigation: 'free', allowZoom: true });
  });

  it('turns zoom off by default for scroll navigation, unless the host allows it', () => {
    expect(resolveEditorConfig({ canvas: { navigation: 'scroll' } }).canvas).toMatchObject({
      navigation: 'scroll',
      allowZoom: false,
    });
    expect(
      resolveEditorConfig({ canvas: { navigation: 'scroll', allowZoom: true } }).canvas.allowZoom,
    ).toBe(true);
  });
});

describe('useCanvasPanZoom gestures', () => {
  let container: HTMLDivElement;
  let root: Root;
  let state: ReturnType<typeof useCanvasPanZoom> | null = null;

  function Probe({
    navigation,
    allowZoom,
    constrainPan,
  }: {
    navigation: CanvasNavigation;
    allowZoom?: boolean;
    constrainPan?: (pan: PanPoint, zoom: number) => PanPoint;
  }) {
    const ref = useRef<HTMLDivElement>(null);
    state = useCanvasPanZoom({ containerRef: ref, navigation, allowZoom, constrainPan });
    return <div ref={ref} data-testid="surface" />;
  }

  const surface = () => container.querySelector('[data-testid="surface"]') as HTMLDivElement;
  // happy-dom ignores modifier keys in the WheelEvent init, so set them on the event.
  const wheel = ({ ctrlKey, metaKey, ...init }: WheelEventInit) =>
    act(() => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
      if (ctrlKey) Object.defineProperty(event, 'ctrlKey', { value: true });
      if (metaKey) Object.defineProperty(event, 'metaKey', { value: true });
      surface().dispatchEvent(event);
    });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    state = null;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('scroll: wheel moves only vertically, within the constraint', () => {
    const constrainPan = (pan: PanPoint, zoom: number) => constrainScrollPan(pan, zoom, bounds);
    act(() =>
      root.render(<Probe navigation="scroll" allowZoom={false} constrainPan={constrainPan} />),
    );
    expect(state!.pan).toEqual({ x: 52, y: 0 });

    wheel({ deltaX: 300, deltaY: 250 });
    expect(state!.pan).toEqual({ x: 52, y: -250 });

    wheel({ deltaY: -1000 });
    expect(state!.pan.y).toBe(0);

    wheel({ deltaY: 99999 });
    expect(state!.pan.y).toBe(-1496);
  });

  it('scroll without zoom: Cmd/Ctrl+wheel neither zooms nor pans', () => {
    act(() => root.render(<Probe navigation="scroll" allowZoom={false} />));
    wheel({ deltaY: -100, ctrlKey: true });
    wheel({ deltaY: -100, metaKey: true });
    expect(state!.zoom).toBe(1);
    expect(state!.pan).toEqual({ x: 0, y: 0 });
  });

  it('scroll: Space and the H shortcut do not arm panning', () => {
    act(() => root.render(<Probe navigation="scroll" />));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    });
    expect(state!.isSpacePressed).toBe(false);
    expect(state!.toolMode).toBe('select');
  });

  it('scroll: setPan from the canvas is constrained too', () => {
    const constrainPan = (pan: PanPoint, zoom: number) => constrainScrollPan(pan, zoom, bounds);
    act(() => root.render(<Probe navigation="scroll" constrainPan={constrainPan} />));
    act(() => state!.setPan({ x: -400, y: 100 }));
    expect(state!.pan).toEqual({ x: 52, y: 0 });
  });

  it('free: wheel pans both ways and Ctrl+wheel zooms (unchanged)', () => {
    act(() => root.render(<Probe navigation="free" />));
    wheel({ deltaX: 30, deltaY: 40 });
    expect(state!.pan).toEqual({ x: -30, y: -40 });
    wheel({ deltaY: -100, ctrlKey: true });
    expect(state!.zoom).toBeGreaterThan(1);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    });
    expect(state!.toolMode).toBe('hand');
  });
});

describe('EditorCanvas with navigation: "scroll"', () => {
  const registry = createDefaultComponentRegistry();
  const pageA = createBlankDocument('Page A');
  const pageB = createBlankDocument('Page B');
  const pages: EditorPageItem[] = [
    { id: 'a', name: 'Page A', slug: '/', document: pageA, position: { x: 900, y: 700 } },
    { id: 'b', name: 'Page B', slug: '/b', document: pageB },
  ];

  beforeEach(() => {
    useEditorStore.getState().setDocument(pageA);
    useEditorStore.setState({ editorMode: 'advance', previewMode: false });
  });

  it('free (default): every page, the hand tool and the dot grid', () => {
    const html = renderToString(
      <EditorCanvas
        registry={registry}
        viewport="desktop"
        document={pageA}
        pages={pages}
        activePageId="a"
      />,
    );
    expect(html).toContain('data-canvas-navigation="free"');
    expect(html).toContain('data-testid="canvas-artboard-slot-a"');
    expect(html).toContain('data-testid="canvas-artboard-slot-b"');
    expect(html).toContain('data-testid="tool-hand-btn"');
    expect(html).toContain('radial-gradient');
  });

  it('shows only the active page, no zoom toolbar, no dot grid, ignoring stored positions', () => {
    const html = renderToString(
      <EditorCanvas
        registry={registry}
        viewport="desktop"
        document={pageA}
        pages={pages}
        activePageId="a"
        config={{ navigation: 'scroll' }}
      />,
    );
    expect(html).toContain('data-canvas-navigation="scroll"');
    expect(html).toContain('data-testid="canvas-artboard-slot-a"');
    expect(html).not.toContain('data-testid="canvas-artboard-slot-b"');
    expect(html).not.toContain('data-testid="canvas-zoom-toolbar"');
    expect(html).not.toContain('radial-gradient');
    // Stored free-canvas position (900, 700) is not used: the page sits at the surface padding.
    expect(html).toMatch(/data-testid="canvas-artboard-slot-a"[^>]*style="[^"]*left:48px;top:48px/);
  });

  it('with allowZoom: zoom controls but no hand/select tools', () => {
    const html = renderToString(
      <EditorCanvas
        registry={registry}
        viewport="desktop"
        document={pageA}
        pages={pages}
        activePageId="a"
        config={{ navigation: 'scroll', allowZoom: true }}
      />,
    );
    expect(html).toContain('data-testid="canvas-zoom-toolbar"');
    expect(html).toContain('data-testid="zoom-in-btn"');
    expect(html).not.toContain('data-testid="tool-hand-btn"');
  });

  it('centers and fits the page once the canvas has a size', () => {
    const widthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const heightDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    const offsetDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 1000,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => 700,
    });
    // A long page: the artboard slot measures 3000px tall.
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get: () => 3000,
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() =>
        root.render(
          <EditorCanvas
            registry={registry}
            viewport="desktop"
            document={pageA}
            pages={pages}
            activePageId="a"
            fluidWidth={1440}
            config={{ navigation: 'scroll' }}
          />,
        ),
      );
      const layer = host.querySelector('[data-testid="canvas-transform-layer"]') as HTMLElement;
      const zoom = computeScrollFitZoom(1000, 1440);
      const x = Math.round(1000 / 2 - (48 + 1440 / 2) * zoom);
      expect(layer.style.transform).toBe(`translate3d(${x}px, 0px, 0px) scale(${zoom})`);

      // The wheel only scrolls vertically.
      const viewport = host.querySelector(
        '[data-testid="canvas-viewport-container"]',
      ) as HTMLElement;
      act(() => {
        viewport.dispatchEvent(
          new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 200, deltaY: 120 }),
        );
      });
      expect(layer.style.transform).toBe(`translate3d(${x}px, -120px, 0px) scale(${zoom})`);

      // ...and stops at the bottom of the page: 700 - (48 + 3000 + 48) * zoom.
      act(() => {
        viewport.dispatchEvent(
          new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 99999 }),
        );
      });
      const bottom = Math.round(700 - (48 + 3000 + 48) * zoom);
      expect(layer.style.transform).toBe(`translate3d(${x}px, ${bottom}px, 0px) scale(${zoom})`);
    } finally {
      act(() => root.unmount());
      host.remove();
      if (widthDescriptor)
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDescriptor);
      if (heightDescriptor)
        Object.defineProperty(HTMLElement.prototype, 'clientHeight', heightDescriptor);
      if (offsetDescriptor)
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetDescriptor);
    }
  });
});
