// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import React, { act } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import type { Node, PageDocument } from '@kubuild/schema';
import { starterPageFixture } from '@kubuild/schema';
import { createBlankDocument } from '@kubuild/core';
import {
  createDefaultComponentRegistry,
  STARTER_BLOCKS,
  type ComponentDefaultChildSpec,
  type ComponentDefinition,
} from '@kubuild/components';
import { KubuildRenderer } from '../src/renderer';

/**
 * STORA-665: the prerender + hydrate contract. A page rendered with `renderToString` on the
 * server must hydrate in the browser without React discarding the server HTML. Every type
 * of the default registry and every starter block is rendered in `runtime` mode with
 * `responsive="css"` — the combination hosts use for published pages.
 */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const registry = createDefaultComponentRegistry();

function nodeFromSpec(spec: ComponentDefaultChildSpec, id: string): Node {
  return {
    id,
    type: spec.type,
    props: { ...(spec.props || {}) },
    styles: spec.styles ?? {},
    children: (spec.children || []).map((child, index) => nodeFromSpec(child, `${id}_${index}`)),
  };
}

function nodeFromDefinition(def: ComponentDefinition): Node {
  return nodeFromSpec(
    {
      type: def.type,
      props: def.defaultProps,
      styles: def.defaultStyles,
      children: def.defaultChildren,
    },
    `node_${def.type.replace(/[^a-z0-9]/gi, '_')}`,
  );
}

/**
 * Wraps a node in the parents the editor would require (e.g. table-cell → table-row →
 * table), so it sits in valid HTML the way it would on a real page.
 */
function placeable(node: Node, depth = 0): Node {
  const def = registry.get(node.type);
  if (!def?.disallowedParents?.includes('page') || depth > 4) return node;
  const parentDef = registry
    .list()
    .find((candidate) => candidate.allowedChildren?.includes(node.type));
  if (!parentDef) return node;
  return placeable(
    {
      id: `${node.id}_parent`,
      type: parentDef.type,
      props: { ...(parentDef.defaultProps || {}) },
      styles: {},
      children: [node],
    },
    depth + 1,
  );
}

function pageWith(children: Node[]): PageDocument {
  const doc = createBlankDocument('Hydration');
  // Fixed root id: the page must not depend on anything generated per render.
  doc.document = { ...doc.document, id: 'root-page', children };
  return doc;
}

interface HydrationReport {
  recoverable: string[];
  consoleErrors: string[];
  serverHtml: string;
}

const mounted: Array<{ root: Root; container: HTMLElement }> = [];

afterEach(() => {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function prerenderAndHydrate(element: React.ReactElement): HydrationReport {
  const serverHtml = renderToString(element);
  const container = document.createElement('div');
  container.innerHTML = serverHtml;
  document.body.appendChild(container);

  const recoverable: string[] = [];
  const consoleErrors: string[] = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args.map(String).join(' ').slice(0, 400));
  });
  try {
    let root!: Root;
    act(() => {
      root = hydrateRoot(container, element, {
        onRecoverableError: (error) =>
          recoverable.push(String((error as Error)?.message ?? error).slice(0, 400)),
      });
    });
    mounted.push({ root, container });
  } finally {
    spy.mockRestore();
  }
  return { recoverable, consoleErrors, serverHtml };
}

function expectCleanHydration(report: HydrationReport) {
  expect(report.recoverable).toEqual([]);
  expect(report.consoleErrors.filter((m) => /hydrat|did not match|server/i.test(m))).toEqual([]);
}

const published = (doc: PageDocument) => (
  <KubuildRenderer document={doc} registry={registry} mode="runtime" responsive="css" />
);

describe('prerender + hydrate (STORA-665)', () => {
  it.each(registry.list().map((def) => [def.type, def] as const))(
    '"%s" hydrates cleanly',
    (_type, def) => {
      expectCleanHydration(
        prerenderAndHydrate(published(pageWith([placeable(nodeFromDefinition(def))]))),
      );
    },
  );

  it.each(STARTER_BLOCKS.map((block) => [block.id, block] as const))(
    'starter block "%s" hydrates cleanly',
    (_id, block) => {
      let counter = 0;
      const tree = block.createNodeTree((prefix = 'node') => `${prefix}_${counter++}`);
      expectCleanHydration(prerenderAndHydrate(published(pageWith([tree]))));
    },
  );

  it('the starter page fixture hydrates cleanly', () => {
    expectCleanHydration(prerenderAndHydrate(published(starterPageFixture as PageDocument)));
  });

  describe('variants', () => {
    const def = (type: string) => nodeFromDefinition(registry.get(type)!);
    const withProps = (node: Node, props: Record<string, unknown>): Node => ({
      ...node,
      props: { ...node.props, ...props },
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    /** Renders on the "server", lets time pass, then hydrates — as a CDN-cached page would. */
    function hydrateLater(
      doc: PageDocument,
      delayMs: number,
      context?: Record<string, unknown>,
    ): HydrationReport {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-08T10:00:00.400Z'));
      const element = (
        <KubuildRenderer
          document={doc}
          registry={registry}
          mode="runtime"
          responsive="css"
          context={context}
        />
      );
      const serverHtml = renderToString(element);
      vi.setSystemTime(new Date(Date.now() + delayMs));
      const container = document.createElement('div');
      container.innerHTML = serverHtml;
      document.body.appendChild(container);
      const recoverable: string[] = [];
      const consoleErrors: string[] = [];
      const spy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        consoleErrors.push(args.map(String).join(' ').slice(0, 400));
      });
      try {
        let root!: Root;
        act(() => {
          root = hydrateRoot(container, element, {
            onRecoverableError: (error) =>
              recoverable.push(String((error as Error)?.message ?? error).slice(0, 400)),
          });
        });
        mounted.push({ root, container });
      } finally {
        spy.mockRestore();
      }
      return { recoverable, consoleErrors, serverHtml };
    }

    it.each([
      [
        'evergreen countdown, hydrated 3 hours later',
        withProps(def('countdown'), { mode: 'evergreen', durationMinutes: 90 }),
      ],
      [
        'fixed countdown in the future',
        withProps(def('countdown'), {
          mode: 'fixed',
          targetDate: '2026-12-31T23:59:59',
          timezone: 'Asia/Jakarta',
        }),
      ],
      [
        'fixed countdown already expired',
        withProps(def('countdown'), {
          mode: 'fixed',
          targetDate: '2026-01-01T00:00:00',
          expireBehavior: 'hide',
        }),
      ],
    ])('%s', (_label, node) => {
      expectCleanHydration(hydrateLater(pageWith([node]), 3 * 60 * 60 * 1000 + 700));
    });

    it.each([
      ['tabs on the second tab', withProps(def('tabs'), { activeIndex: 1 })],
      [
        'accordion with the second item open, multiple allowed',
        withProps(def('accordion'), { defaultOpenIndex: 1, allowMultiple: true }),
      ],
      ['carousel with autoplay', withProps(def('carousel'), { autoplay: true, interval: 1000 })],
      ['rating with a half star', withProps(def('rating'), { value: 3.5 })],
    ])('%s', (_label, node) => {
      expectCleanHydration(hydrateLater(pageWith([node]), 1500));
    });

    it('responsive breakpoint styles, hover state, entrance animation and theme tokens', () => {
      const doc = pageWith([
        {
          id: 'hero',
          type: 'section',
          props: {},
          styles: {
            base: { padding: '64px', backgroundColor: 'var(--kb-color-primary)' },
            tablet: { padding: '32px' },
            mobile: { padding: '16px', flexDirection: 'column' },
            states: { hover: { opacity: 0.9 } },
          },
          animation: { type: 'fade-up', duration: 600, delay: 100, easing: 'ease-out', once: true },
          children: [
            {
              id: 'title',
              type: 'heading',
              props: { text: 'Serum Glow', level: 1 },
              styles: { mobile: { fontSize: '28px' } },
            },
          ],
        } as Node,
      ]);
      doc.theme = { colors: { primary: '#dc2626' }, fonts: { body: 'Inter, sans-serif' } };
      expectCleanHydration(hydrateLater(doc, 2000));
    });

    it('variable bindings resolved from the same context on both sides', () => {
      const doc = pageWith([
        { id: 'price', type: 'heading', props: { text: 'Hanya {{ product.price }}', level: 2 } },
        {
          id: 'store',
          type: 'text',
          props: { content: { type: 'variable', key: 'store.name', fallback: 'Toko' } },
        },
      ]);
      expectCleanHydration(
        hydrateLater(doc, 500, {
          variables: { product: { price: 'Rp149.000' }, store: { name: 'Glow Store' } },
        }),
      );
    });

    it('a form with required fields and default values', () => {
      const form = def('form');
      expectCleanHydration(hydrateLater(pageWith([form]), 500));
    });
  });

  describe('<style> elements', () => {
    it('server CSS is raw (no &quot; / &gt;), so selectors match before hydration', () => {
      const doc = pageWith([
        {
          id: 'hero',
          type: 'section',
          props: {},
          styles: {
            base: { padding: '48px' },
            mobile: { padding: '16px', fontFamily: '"Inter", sans-serif' },
          },
          children: [],
        },
      ]);
      const html = renderToString(published(doc));
      const css =
        /<style data-kubuild-responsive-styles[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
      expect(css).toContain('[data-kubuild-node="hero"]');
      expect(css).not.toContain('&quot;');
      expect(css).not.toContain('&gt;');
    });

    it('CSS cannot close the <style> element', () => {
      const doc = pageWith([
        {
          id: 'x',
          type: 'section',
          props: {},
          styles: {
            base: { padding: '1px' },
            mobile: { fontFamily: 'a</style><img src=x onerror=alert(1)>' },
            states: { hover: { color: 'red</style><b>pwned</b>' } },
          },
          children: [],
        },
      ]);
      const html = renderToString(published(doc));
      expect(html).not.toContain('</style><img');
      expect(html).not.toContain('<img src=x');
      expect(html).not.toContain('<b>pwned</b>');
      expectCleanHydration(prerenderAndHydrate(published(doc)));
    });
  });

  it('a control mismatch is detected (the harness is not blind)', () => {
    let isServer = true;
    function Unstable() {
      return <span>{isServer ? 'server' : 'client'}</span>;
    }
    const html = renderToString(<Unstable />);
    isServer = false;
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const recoverable: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      act(() => {
        const root = hydrateRoot(container, <Unstable />, {
          onRecoverableError: (e) => recoverable.push(e),
        });
        mounted.push({ root, container });
      });
    } finally {
      spy.mockRestore();
    }
    expect(recoverable.length).toBeGreaterThan(0);
  });
});
