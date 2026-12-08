// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act, forwardRef, memo, useEffect, useState } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { ComponentRegistry, createDefaultComponentRegistry } from '@kubuild/components';
import { createBlankDocument, type Diagnostic } from '@kubuild/core';
import type { Node, PageDocument } from '@kubuild/schema';
import { KubuildRenderer } from '../src/renderer';
import { useRenderMode, type CustomRendererProps } from '../src/custom-component';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE = createBlankDocument('Custom');

/** New document object each call, same root id — so re-renders update instead of remounting. */
function page(children: Node[]): PageDocument {
  return { ...BASE, document: { ...BASE.document, children } };
}

function Counter({ props, styles, onClick }: CustomRendererProps): React.ReactElement {
  const [count, setCount] = useState(Number(props.start ?? 0));
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div style={styles} onClick={onClick} data-testid="counter" data-mounted={String(mounted)}>
      <button type="button" onClick={() => setCount((c) => c + 1)}>
        {count}
      </button>
    </div>
  );
}

function OneHook(): React.ReactElement {
  const [label] = useState('one');
  return <span data-testid="one-hook">{label}</span>;
}

function ModeBadge(): React.ReactElement {
  return <em data-testid="nested-mode">{useRenderMode()}</em>;
}

function Checkout({ mode, props }: CustomRendererProps): React.ReactElement {
  return (
    <section data-testid="checkout" data-mode={mode}>
      {mode === 'editor' ? 'Preview' : `Buy ${String(props.productId)}`}
      <ModeBadge />
    </section>
  );
}

function registry(): ComponentRegistry {
  const r = createDefaultComponentRegistry();
  r.register({ type: 'custom.counter', label: 'Counter', category: 'custom', renderer: Counter });
  r.register({
    type: 'custom.checkout',
    label: 'Checkout',
    category: 'custom',
    renderer: Checkout,
  });
  r.register({ type: 'custom.oneHook', label: 'One hook', category: 'custom', renderer: OneHook });
  return r;
}

describe('custom component renderers (STORA-670)', () => {
  let container: HTMLDivElement;
  let root: Root | null;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = null;
  });

  afterEach(() => {
    if (root) act(() => root!.unmount());
    container.remove();
  });

  function render(element: React.ReactElement) {
    if (!root) root = createRoot(container);
    act(() => root!.render(element));
  }

  it('passes mode as a prop and through useRenderMode()', () => {
    const r = registry();
    const doc = page([{ id: 'co', type: 'custom.checkout', props: { productId: 'p-1' } }]);

    render(<KubuildRenderer document={doc} registry={r} mode="editor" />);
    expect(container.querySelector('[data-testid="checkout"]')?.getAttribute('data-mode')).toBe(
      'editor',
    );
    expect(container.querySelector('[data-testid="checkout"]')?.textContent).toContain('Preview');
    expect(container.querySelector('[data-testid="nested-mode"]')?.textContent).toBe('editor');

    render(<KubuildRenderer document={doc} registry={r} mode="runtime" />);
    expect(container.querySelector('[data-testid="checkout"]')?.textContent).toContain('Buy p-1');
    expect(container.querySelector('[data-testid="nested-mode"]')?.textContent).toBe('runtime');
  });

  it('defaults useRenderMode() to runtime outside a custom component', () => {
    render(<ModeBadge />);
    expect(container.textContent).toBe('runtime');
  });

  it('gives a renderer its own hooks: state survives re-renders and node type swaps do not break hook order', () => {
    const r = registry();
    const onError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <KubuildRenderer
          document={page([{ id: 'n1', type: 'custom.counter', props: { start: 1 } }])}
          registry={r}
        />,
      );
      const button = () =>
        container.querySelector('[data-testid="counter"] button') as HTMLButtonElement;
      expect(container.querySelector('[data-testid="counter"]')?.getAttribute('data-mounted')).toBe(
        'true',
      );
      act(() => button().click());
      expect(button().textContent).toBe('2');

      // Same node id switching between renderers with different hook counts. Before STORA-670
      // the renderer's hooks ran inside NodeRenderer, so this turned the whole page into an
      // error box ("Internal React error: Expected static flag was missing").
      render(
        <KubuildRenderer
          document={page([{ id: 'n1', type: 'custom.oneHook', props: {} }])}
          registry={r}
        />,
      );
      expect(container.querySelector('[data-testid="one-hook"]')?.textContent).toBe('one');
      render(
        <KubuildRenderer
          document={page([{ id: 'n1', type: 'heading', props: { text: 'Swapped', level: 2 } }])}
          registry={r}
        />,
      );
      expect(container.textContent).toContain('Swapped');
      render(
        <KubuildRenderer
          document={page([{ id: 'n1', type: 'custom.counter', props: { start: 5 } }])}
          registry={r}
        />,
      );
      expect(button().textContent).toBe('5');
      render(
        <KubuildRenderer
          document={page([{ id: 'n1', type: 'custom.oneHook', props: {} }])}
          registry={r}
        />,
      );
      render(
        <KubuildRenderer
          document={page([{ id: 'n1', type: 'custom.counter', props: { start: 7 } }])}
          registry={r}
        />,
      );
      expect(button().textContent).toBe('7');

      expect(onError).not.toHaveBeenCalled();
      expect(container.querySelector('[data-kubuild-error]')).toBeNull();
    } finally {
      onError.mockRestore();
    }
  });

  it('accepts memo and forwardRef renderers', () => {
    const r = createDefaultComponentRegistry();
    r.register({
      type: 'custom.memo',
      label: 'Memo',
      category: 'custom',
      renderer: memo(({ props }: CustomRendererProps) => (
        <b data-testid="memo">{String(props.label)}</b>
      )),
    });
    r.register({
      type: 'custom.ref',
      label: 'Ref',
      category: 'custom',
      renderer: forwardRef<HTMLElement, CustomRendererProps>(({ mode }, ref) => (
        <i ref={ref} data-testid="ref">
          {mode}
        </i>
      )),
    });
    render(
      <KubuildRenderer
        document={page([
          { id: 'm', type: 'custom.memo', props: { label: 'memoized' } },
          { id: 'f', type: 'custom.ref', props: {} },
        ])}
        registry={r}
        mode="editor"
      />,
    );
    expect(container.querySelector('[data-testid="memo"]')?.textContent).toBe('memoized');
    expect(container.querySelector('[data-testid="ref"]')?.textContent).toBe('editor');
  });

  it('keeps render errors contained: error box + diagnostic in the editor, hidden placeholder at runtime', () => {
    const r = createDefaultComponentRegistry();
    r.register({
      type: 'custom.broken',
      label: 'Broken',
      category: 'custom',
      renderer: () => {
        throw new Error('Exploded during render!');
      },
    });
    const doc = page([
      { id: 'ok', type: 'heading', props: { text: 'Healthy', level: 2 } },
      { id: 'bad', type: 'custom.broken', props: {} },
    ]);
    const diagnostics: Diagnostic[] = [];
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <KubuildRenderer
          document={doc}
          registry={r}
          mode="editor"
          onDiagnostic={(d) => diagnostics.push(d)}
        />,
      );
      expect(container.textContent).toContain('Healthy');
      expect(container.textContent).toContain('Component Render Error:');
      expect(container.textContent).toContain('Exploded during render!');
      expect(
        diagnostics.some(
          (d) => d.nodeId === 'bad' && d.message.includes('Exploded during render!'),
        ),
      ).toBe(true);

      act(() => root!.unmount());
      root = null;
      render(<KubuildRenderer document={doc} registry={r} mode="runtime" />);
      expect(container.textContent).toContain('Healthy');
      expect(container.textContent).not.toContain('Exploded');
      expect(container.querySelector('[data-kubuild-error="custom.broken"]')).not.toBeNull();
    } finally {
      consoleError.mockRestore();
    }
  });

  it('server-renders the rest of the page when a custom component throws there', () => {
    const r = createDefaultComponentRegistry();
    r.register({
      type: 'custom.broken',
      label: 'Broken',
      category: 'custom',
      renderer: () => {
        throw new Error('server only failure');
      },
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const html = renderToString(
        <KubuildRenderer
          document={page([
            { id: 'ok', type: 'heading', props: { text: 'Healthy', level: 2 } },
            { id: 'bad', type: 'custom.broken', props: {} },
          ])}
          registry={r}
          mode="runtime"
        />,
      );
      expect(html).toContain('Healthy');
      expect(html).toContain('data-kubuild-pending="custom.broken"');
    } finally {
      consoleError.mockRestore();
    }
  });

  it('hydrates a server-rendered custom component with hooks without mismatches', () => {
    const r = registry();
    const doc = page([
      { id: 'n1', type: 'custom.counter', props: { start: 3 } },
      { id: 'co', type: 'custom.checkout', props: { productId: 'p-9' } },
    ]);
    const element = <KubuildRenderer document={doc} registry={r} mode="runtime" responsive="css" />;
    container.innerHTML = renderToString(element);

    const recoverable: unknown[] = [];
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      act(() => {
        root = hydrateRoot(container, element, {
          onRecoverableError: (error) => recoverable.push(error),
        });
      });
      expect(recoverable).toEqual([]);
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
    const button = container.querySelector('[data-testid="counter"] button') as HTMLButtonElement;
    expect(button.textContent).toBe('3');
    act(() => button.click());
    expect(button.textContent).toBe('4');
    expect(container.querySelector('[data-testid="checkout"]')?.textContent).toContain('Buy p-9');
  });
});
