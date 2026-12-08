import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { KubuildRenderer } from '../src/renderer';
import { modalManager } from '../src/action-runners';
import { createDefaultComponentRegistry, ComponentRegistry, STARTER_BLOCKS } from '@kubuild/components';
import { createBlankDocument } from '@kubuild/core';
import { ActionHandler, RuntimeContext } from '@kubuild/core';
import { Node, PageDocument, starterPageFixture } from '@kubuild/schema';

describe('KubuildRenderer', () => {
  it('renders a simple document to HTML markup', () => {
    const doc = createBlankDocument('Test Page');
    doc.document.children = [
      {
        id: 'heading-1',
        type: 'heading',
        props: { text: 'Hello World', level: 1 },
      },
    ];

    const registry = createDefaultComponentRegistry();
    const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);
    expect(html).toContain('Hello World');
    expect(html).toContain('heading-1');
  });
});

describe('STORA-030: Recursive Document Renderer & Error Handling', () => {
  const registry = createDefaultComponentRegistry();

  describe('Acceptance Criteria 1: Starter page fixture renders every core component', () => {
    it('renders the complete starter page fixture markup containing page, section, container, heading, text, image, and button', () => {
      const html = renderToString(<KubuildRenderer document={starterPageFixture} registry={registry} />);

      // Root Page
      expect(html).toContain('id="root-page"');
      // Section
      expect(html).toContain('id="hero-section"');
      expect(html).toContain('<section');
      // Container
      expect(html).toContain('id="hero-container"');
      // Heading
      expect(html).toContain('id="hero-heading"');
      expect(html).toContain('Build Once, Render Anywhere');
      // Text
      expect(html).toContain('id="hero-text"');
      expect(html).toContain('KUBUILD is an open, portable web page builder engine');
      // Image
      expect(html).toContain('id="hero-image"');
      expect(html).toContain('alt="KUBUILD Platform Graphic"');
      // Button
      expect(html).toContain('id="hero-button"');
      expect(html).toContain('Get Started');
    });
  });

  describe('Acceptance Criteria 2: Child elements rendered strictly in document order', () => {
    it('preserves the exact chronological order of children nodes in output markup', () => {
      const doc = createBlankDocument('Order Test');
      doc.document.children = [
        { id: 'first-heading', type: 'heading', props: { text: 'First Element', level: 2 } },
        { id: 'second-text', type: 'text', props: { content: 'Second Element' } },
        { id: 'third-button', type: 'button', props: { label: 'Third Element' } },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);

      const firstIndex = html.indexOf('First Element');
      const secondIndex = html.indexOf('Second Element');
      const thirdIndex = html.indexOf('Third Element');

      expect(firstIndex).toBeGreaterThan(-1);
      expect(secondIndex).toBeGreaterThan(firstIndex);
      expect(thirdIndex).toBeGreaterThan(secondIndex);
    });
  });

  describe('Acceptance Criteria 3: Unknown component handling in editor vs runtime mode', () => {
    const docWithUnknown = createBlankDocument('Unknown Component Test');
    docWithUnknown.document.children = [
      {
        id: 'node-mystery',
        type: 'non-existent-widget',
        props: { foo: 'bar' },
        children: [
          { id: 'nested-text', type: 'text', props: { content: 'Nested Content' } },
        ],
      },
    ];

    it('renders a diagnostic placeholder in editor mode', () => {
      const html = renderToString(
        <KubuildRenderer document={docWithUnknown} registry={registry} mode="editor" />,
      );

      expect(html).toContain('Unknown Component:');
      expect(html).toContain('non-existent-widget');
      expect(html).toContain('node-mystery');
      expect(html).toContain('data-kubuild-unknown="non-existent-widget"');
      expect(html).toContain('Nested Content');
    });

    it('renders a safe fallback container in runtime mode without diagnostic placeholder', () => {
      const html = renderToString(
        <KubuildRenderer document={docWithUnknown} registry={registry} mode="runtime" />,
      );

      expect(html).not.toContain('Unknown Component:');
      expect(html).toContain('data-kubuild-unknown="non-existent-widget"');
      expect(html).toContain('Nested Content');
    });
  });

  describe('Acceptance Criteria 4: Custom Component Extension rendering via Registry', () => {
    it('executes custom component renderer registered in ComponentRegistry', () => {
      const customRegistry = new ComponentRegistry();
      customRegistry.register({
        type: 'custom-card',
        label: 'Custom Card',
        category: 'custom',
        renderer: ({ props, children }: { props: Record<string, unknown>; children?: React.ReactNode }) => (
          <div className="my-custom-card" data-testid="custom-card">
            <h3>{String(props.cardTitle || '')}</h3>
            <div className="card-body">{children}</div>
          </div>
        ),
      });

      const doc = createBlankDocument('Custom Card Test');
      doc.document.children = [
        {
          id: 'card-1',
          type: 'custom-card',
          props: { cardTitle: 'Special Announcement' },
          children: [
            { id: 'card-text', type: 'text', props: { content: 'Inside the card' } },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={customRegistry} />);

      expect(html).toContain('my-custom-card');
      expect(html).toContain('Special Announcement');
      expect(html).toContain('Inside the card');
    });
  });

  describe('Acceptance Criteria 5: Component Error Boundary prevents full page crash', () => {
    it('catches render errors in editor mode and renders diagnostic error box', () => {
      const faultyRegistry = new ComponentRegistry();
      faultyRegistry.register({
        type: 'faulty-component',
        label: 'Faulty',
        category: 'custom',
        renderer: () => {
          throw new Error('Exploded during render!');
        },
      });

      const doc = createBlankDocument('Error Test');
      doc.document.children = [
        { id: 'good-heading', type: 'heading', props: { text: 'Healthy Component' } },
        { id: 'bad-node', type: 'faulty-component', props: {} },
      ];

      // Suppress expected console.error from React error boundary during test
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const html = renderToString(
        <KubuildRenderer document={doc} registry={faultyRegistry} mode="editor" />,
      );

      spy.mockRestore();

      // On the server the error boundary does not run: the custom component's Suspense
      // boundary switches just that node to client rendering (STORA-670), where
      // ComponentErrorBoundary shows the error box (see custom-component.test.tsx).
      expect(html).toContain('Healthy Component');
      expect(html).toContain('data-kubuild-pending="faulty-component"');
    });

    it('catches render errors in runtime mode and renders safe hidden fallback', () => {
      const faultyRegistry = new ComponentRegistry();
      faultyRegistry.register({
        type: 'faulty-component',
        label: 'Faulty',
        category: 'custom',
        renderer: () => {
          throw new Error('Exploded in production!');
        },
      });

      const doc = createBlankDocument('Error Test Runtime');
      doc.document.children = [
        { id: 'good-heading', type: 'heading', props: { text: 'Healthy Component' } },
        { id: 'bad-node', type: 'faulty-component', props: {} },
      ];

      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const html = renderToString(
        <KubuildRenderer document={doc} registry={faultyRegistry} mode="runtime" />,
      );

      spy.mockRestore();

      expect(html).toContain('Healthy Component');
      // Hidden placeholder; React only embeds the error message in development builds.
      expect(html).toContain('data-kubuild-pending="faulty-component"');
      expect(html).not.toContain('Exploded in production!</');
    });
  });

  describe('Acceptance Criteria 6: Renderer operates independently with no editor state required', () => {
    it('renders cleanly from just a PageDocument without any external store or state', () => {
      const doc = createBlankDocument('Pure Document');
      const html = renderToString(<KubuildRenderer document={doc} />);
      expect(html).toContain('id="root-page"');
    });
  });
});

describe('STORA-022: Content component rendering', () => {
  const registry = createDefaultComponentRegistry();

  function renderNode(node: Node): string {
    const doc = createBlankDocument('Content Test');
    doc.document.children = [node];
    return renderToString(<KubuildRenderer document={doc} registry={registry} />);
  }

  describe('image', () => {
    it('prefers a direct "src" URL when both src and asset are present', () => {
      const html = renderNode({
        id: 'img-1',
        type: 'image',
        props: {
          src: 'https://example.com/direct.png',
          asset: { type: 'asset', assetId: 'a1', fallbackUrl: 'https://example.com/fallback.png' },
          alt: 'A picture',
        },
      });
      expect(html).toContain('src="https://example.com/direct.png"');
      expect(html).toContain('alt="A picture"');
    });

    it('falls back to the asset reference\'s fallbackUrl when no direct src is given', () => {
      const html = renderNode({
        id: 'img-2',
        type: 'image',
        props: {
          asset: { type: 'asset', assetId: 'a1', fallbackUrl: 'https://example.com/fallback.png' },
          alt: 'A picture',
        },
      });
      expect(html).toContain('src="https://example.com/fallback.png"');
    });

    it('renders no src attribute when neither src nor a resolvable asset is present', () => {
      const html = renderNode({ id: 'img-3', type: 'image', props: { alt: 'No source' } });
      expect(html).not.toMatch(/src="[^"]+"/);
      expect(html).toContain('alt="No source"');
    });
  });

  describe('button', () => {
    it('renders as a semantic <a> when href is present', () => {
      const html = renderNode({ id: 'btn-1', type: 'button', props: { label: 'Go', href: '/docs' } });
      expect(html).toMatch(/<a[^>]*href="\/docs"[^>]*>Go<\/a>/);
    });

    it('renders as a <button> when only an action is present (no href)', () => {
      const html = renderNode({
        id: 'btn-2',
        type: 'button',
        props: { label: 'Submit', action: { type: 'navigate', payload: { url: '/docs' } } },
      });
      expect(html).toMatch(/<button[^>]*>Submit<\/button>/);
    });

    it('renders the disabled attribute on <button> when disabled is true', () => {
      const html = renderNode({ id: 'btn-3', type: 'button', props: { label: 'Nope', disabled: true } });
      expect(html).toMatch(/<button[^>]*disabled[^>]*>Nope<\/button>/);
    });

    it('ignores href when disabled, rendering a disabled <button> instead of a link', () => {
      const html = renderNode({
        id: 'btn-4',
        type: 'button',
        props: { label: 'Disabled Link', href: '/docs', disabled: true },
      });
      expect(html).toMatch(/<button[^>]*disabled[^>]*>Disabled Link<\/button>/);
      expect(html).not.toContain('<a');
    });
  });
});

describe('STORA-031: RenderContext resolution', () => {
  const registry = createDefaultComponentRegistry();

  function renderNode(node: Node, context?: RuntimeContext): { html: string; doc: PageDocument } {
    const doc = createBlankDocument('Context Test');
    doc.document.children = [node];
    const html = renderToString(<KubuildRenderer document={doc} registry={registry} context={context} />);
    return { html, doc };
  }

  it('resolves an image asset through context.assetProvider when no direct src is given', () => {
    const context: RuntimeContext = {
      assetProvider: {
        resolve: (assetId) => `https://cdn.example.com/${assetId}.png`,
      },
    };
    const { html } = renderNode(
      {
        id: 'img-ctx',
        type: 'image',
        props: { asset: { type: 'asset', assetId: 'a1', fallbackUrl: 'https://example.com/fallback.png' } },
      },
      context,
    );
    expect(html).toContain('src="https://cdn.example.com/a1.png"');
  });

  it('falls back to fallbackUrl when assetProvider.resolve returns a Promise (async result unusable during sync render)', () => {
    const context: RuntimeContext = {
      assetProvider: {
        resolve: async (assetId) => `https://cdn.example.com/${assetId}.png`,
      },
    };
    const { html } = renderNode(
      {
        id: 'img-async',
        type: 'image',
        props: { asset: { type: 'asset', assetId: 'a1', fallbackUrl: 'https://example.com/fallback.png' } },
      },
      context,
    );
    expect(html).toContain('src="https://example.com/fallback.png"');
  });

  it('marks a button action as resolved when a matching handler is registered in context.actionRegistry', () => {
    const handlers = new Map<string, ActionHandler>();
    const context: RuntimeContext = {
      actionRegistry: {
        get: (type) => handlers.get(type),
        register: (type, handler) => handlers.set(type, handler),
        unregister: (type) => handlers.delete(type),
      },
    };
    context.actionRegistry!.register('navigate', () => {});

    const { html } = renderNode(
      { id: 'btn-ctx', type: 'button', props: { label: 'Go', action: { type: 'navigate' } } },
      context,
    );
    expect(html).toContain('data-kubuild-action="navigate"');
    expect(html).toContain('data-kubuild-action-resolved="true"');
  });

  it('marks a button action as unresolved when no handler is registered for it', () => {
    const context: RuntimeContext = {
      actionRegistry: { get: () => undefined, register: () => {}, unregister: () => {} },
    };
    const { html } = renderNode(
      { id: 'btn-unresolved', type: 'button', props: { label: 'Go', action: { type: 'unknown-action' } } },
      context,
    );
    expect(html).toContain('data-kubuild-action-resolved="false"');
  });

  it('does not mutate the document while resolving asset/action context', () => {
    const context: RuntimeContext = {
      assetProvider: { resolve: (assetId) => `https://cdn.example.com/${assetId}.png` },
      actionRegistry: { get: () => () => {}, register: () => {}, unregister: () => {} },
    };
    const before = JSON.stringify({
      id: 'img-immutable',
      type: 'image',
      props: { asset: { type: 'asset', assetId: 'a1' } },
    });
    const node: Node = JSON.parse(before);
    const { doc } = renderNode(node, context);
    expect(JSON.stringify(doc.document.children![0])).toBe(before);
  });
});

describe('STORA-051: Centralized prop resolution & binding type diagnostics', () => {
  const registry = createDefaultComponentRegistry();

  function renderWithDiagnostics(
    node: Node,
    context?: RuntimeContext,
  ): { html: string; diagnostics: unknown[] } {
    const doc = createBlankDocument('Binding Test');
    doc.document.children = [node];
    const diagnostics: unknown[] = [];
    const html = renderToString(
      <KubuildRenderer
        document={doc}
        registry={registry}
        context={context}
        onDiagnostic={(d) => diagnostics.push(d)}
      />,
    );
    return { html, diagnostics };
  }

  it('resolves a compatible binding for heading.text', () => {
    const { html, diagnostics } = renderWithDiagnostics(
      { id: 'h1', type: 'heading', props: { text: { type: 'variable', key: 'site.name' } } },
      { variables: { site: { name: 'My Website' } } },
    );
    expect(html).toContain('My Website');
    expect(diagnostics).toEqual([]);
  });

  it('resolves a compatible binding for text.text', () => {
    const { html, diagnostics } = renderWithDiagnostics(
      { id: 't1', type: 'text', props: { text: { type: 'variable', key: 'tagline' } } },
      { variables: { tagline: 'Build once, render anywhere' } },
    );
    expect(html).toContain('Build once, render anywhere');
    expect(diagnostics).toEqual([]);
  });

  it('still resolves a binding on the deprecated text.content alias, with a DEPRECATED_PROP diagnostic', () => {
    const { html, diagnostics } = renderWithDiagnostics(
      { id: 't1', type: 'text', props: { content: { type: 'variable', key: 'tagline' } } },
      { variables: { tagline: 'Build once, render anywhere' } },
    );
    expect(html).toContain('Build once, render anywhere');
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: 'DEPRECATED_PROP', nodeId: 't1', propName: 'content', canonicalName: 'text' }),
    ]);
  });

  it('resolves compatible bindings for image.src and image.alt', () => {
    const { html, diagnostics } = renderWithDiagnostics(
      {
        id: 'img-1',
        type: 'image',
        props: {
          src: { type: 'variable', key: 'hero.src' },
          alt: { type: 'variable', key: 'hero.alt' },
        },
      },
      { variables: { hero: { src: 'https://example.com/hero.png', alt: 'Hero shot' } } },
    );
    expect(html).toContain('src="https://example.com/hero.png"');
    expect(html).toContain('alt="Hero shot"');
    expect(diagnostics).toEqual([]);
  });

  it('resolves a compatible binding for button.label', () => {
    const { html, diagnostics } = renderWithDiagnostics(
      { id: 'btn-1', type: 'button', props: { label: { type: 'variable', key: 'cta.label' } } },
      { variables: { cta: { label: 'Buy Now' } } },
    );
    expect(html).toContain('Buy Now');
    expect(diagnostics).toEqual([]);
  });

  it('emits an INCOMPATIBLE_BINDING_TYPE diagnostic and falls back safely when a string prop resolves to an object', () => {
    const { html, diagnostics } = renderWithDiagnostics(
      { id: 'img-2', type: 'image', props: { src: { type: 'variable', key: 'bad.src' }, alt: 'ok' } },
      { variables: { bad: { src: { nested: 'object' } } } },
    );
    expect(html).not.toContain('[object Object]');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      code: 'INCOMPATIBLE_BINDING_TYPE',
      propName: 'src',
      expectedType: 'string',
      actualType: 'object',
      nodeId: 'img-2',
    });
  });

  it('does not throw and falls back safely when a number prop resolves to a non-number', () => {
    const { html, diagnostics } = renderWithDiagnostics(
      { id: 'img-3', type: 'image', props: { alt: 'ok', width: { type: 'variable', key: 'bad.width' } } },
      { variables: { bad: { width: 'not-a-number' } } },
    );
    expect(html).toContain('alt="ok"');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ code: 'INCOMPATIBLE_BINDING_TYPE', propName: 'width' });
  });

  it('leaves static (non-binding) values untouched', () => {
    const { html, diagnostics } = renderWithDiagnostics({
      id: 'h2',
      type: 'heading',
      props: { text: 'Plain Static Text' },
    });
    expect(html).toContain('Plain Static Text');
    expect(diagnostics).toEqual([]);
  });

  it('resolves identically in editor mode and runtime mode (preview/runtime share the same resolver)', () => {
    const doc = createBlankDocument('Mode Parity Test');
    doc.document.children = [
      { id: 'h3', type: 'heading', props: { text: { type: 'variable', key: 'site.name' } } },
    ];
    const context: RuntimeContext = { variables: { site: { name: 'Parity Co' } } };

    const editorHtml = renderToString(
      <KubuildRenderer document={doc} registry={registry} context={context} mode="editor" />,
    );
    const runtimeHtml = renderToString(
      <KubuildRenderer document={doc} registry={registry} context={context} mode="runtime" />,
    );

    expect(editorHtml).toContain('Parity Co');
    expect(runtimeHtml).toContain('Parity Co');
  });
});

describe('STORA-052: Collection rendering', () => {
  const registry = createDefaultComponentRegistry();

  function renderCollection(
    collectionProps: Record<string, unknown>,
    context: RuntimeContext,
  ): { html: string; diagnostics: unknown[] } {
    const doc = createBlankDocument('Collection Test');
    doc.document.children = [
      {
        id: 'collection-1',
        type: 'collection',
        props: collectionProps,
        children: [
          { id: 'item-name', type: 'text', props: { text: { type: 'variable', key: 'item.name' } } },
          { id: 'item-price', type: 'text', props: { text: 'Price: {{ item.price }}' } },
        ],
      },
    ];
    const diagnostics: unknown[] = [];
    const html = renderToString(
      <KubuildRenderer
        document={doc}
        registry={registry}
        context={context}
        onDiagnostic={(d) => diagnostics.push(d)}
      />,
    );
    return { html, diagnostics };
  }

  it('renders 3 subtrees in input order for a 3-item array', () => {
    const { html, diagnostics } = renderCollection(
      { sourceKey: 'products', itemAlias: 'item' },
      {
        variables: {
          products: [
            { name: 'Alpha', price: 10 },
            { name: 'Beta', price: 20 },
            { name: 'Gamma', price: 30 },
          ],
        },
      },
    );

    expect(diagnostics).toEqual([]);
    const alphaIndex = html.indexOf('Alpha');
    const betaIndex = html.indexOf('Beta');
    const gammaIndex = html.indexOf('Gamma');
    expect(alphaIndex).toBeGreaterThan(-1);
    expect(betaIndex).toBeGreaterThan(alphaIndex);
    expect(gammaIndex).toBeGreaterThan(betaIndex);
    expect(html).toContain('10');
    expect(html).toContain('20');
    expect(html).toContain('30');
  });

  it('produces unique DOM ids per iteration while sharing the same template data-kubuild-node', () => {
    const { html } = renderCollection(
      { sourceKey: 'products', itemAlias: 'item' },
      { variables: { products: [{ name: 'A', price: 1 }, { name: 'B', price: 2 }, { name: 'C', price: 3 }] } },
    );

    const idMatches = html.match(/id="item-name[^"]*"/g) ?? [];
    expect(new Set(idMatches).size).toBe(idMatches.length);
    expect(idMatches.length).toBe(3);

    const templateRefs = html.match(/data-kubuild-node="item-name"/g) ?? [];
    expect(templateRefs.length).toBe(3);
  });

  it('resolves item.* bindings only within the collection scope, not for outside siblings', () => {
    const doc = createBlankDocument('Scope Leak Test');
    doc.document.children = [
      {
        id: 'collection-1',
        type: 'collection',
        props: { sourceKey: 'products', itemAlias: 'item' },
        children: [{ id: 'item-name', type: 'text', props: { content: { type: 'variable', key: 'item.name' } } }],
      },
      {
        id: 'outside-text',
        type: 'text',
        props: { content: { type: 'variable', key: 'item.name', fallback: 'NO_LEAK' } },
      },
    ];
    const html = renderToString(
      <KubuildRenderer
        document={doc}
        registry={registry}
        context={{ variables: { products: [{ name: 'Alpha' }] } }}
      />,
    );

    expect(html).toContain('Alpha');
    expect(html).toContain('NO_LEAK');
  });

  it('renders zero subtrees for an empty array without a diagnostic', () => {
    const { html, diagnostics } = renderCollection(
      { sourceKey: 'products', itemAlias: 'item' },
      { variables: { products: [] } },
    );
    expect(diagnostics).toEqual([]);
    expect(html).not.toContain('id="item-name');
  });

  it.each([
    ['a string', 'not-an-array'],
    ['an object', { not: 'an array' }],
    ['missing', undefined],
  ])('emits INVALID_COLLECTION_SOURCE and renders no throw when sourceKey resolves to %s', (_label, value) => {
    const { diagnostics } = renderCollection(
      { sourceKey: 'products', itemAlias: 'item' },
      { variables: value === undefined ? {} : { products: value } },
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ code: 'INVALID_COLLECTION_SOURCE', nodeId: 'collection-1' });
  });

  it('shows an editor-mode diagnostic placeholder and a silent runtime-mode fallback for an invalid source', () => {
    const doc = createBlankDocument('Invalid Source Test');
    doc.document.children = [
      { id: 'collection-1', type: 'collection', props: { sourceKey: 'products', itemAlias: 'item' }, children: [] },
    ];
    const context: RuntimeContext = { variables: { products: 'not-an-array' } };

    const editorHtml = renderToString(
      <KubuildRenderer document={doc} registry={registry} context={context} mode="editor" />,
    );
    const runtimeHtml = renderToString(
      <KubuildRenderer document={doc} registry={registry} context={context} mode="runtime" />,
    );

    expect(editorHtml).toContain('Collection: expected an array');
    expect(runtimeHtml).not.toContain('Collection: expected an array');
    expect(runtimeHtml).toContain('data-kubuild-node="collection-1"');
  });

  it('supports a nested collection with a distinct inner itemAlias without corrupting the outer scope', () => {
    const doc = createBlankDocument('Nested Collection Test');
    doc.document.children = [
      {
        id: 'outer',
        type: 'collection',
        props: { sourceKey: 'categories', itemAlias: 'category' },
        children: [
          { id: 'category-name', type: 'text', props: { content: { type: 'variable', key: 'category.label' } } },
          {
            id: 'inner',
            type: 'collection',
            props: { sourceKey: 'category.products', itemAlias: 'product' },
            children: [
              { id: 'product-name', type: 'text', props: { content: { type: 'variable', key: 'product.name' } } },
            ],
          },
        ],
      },
    ];
    const context: RuntimeContext = {
      variables: {
        categories: [{ label: 'Fruits', products: [{ name: 'Apple' }, { name: 'Pear' }] }],
      },
    };

    const html = renderToString(<KubuildRenderer document={doc} registry={registry} context={context} />);
    expect(html).toContain('Fruits');
    expect(html).toContain('Apple');
    expect(html).toContain('Pear');
  });

  it('renders contentEditable elements for heading and text in editor mode', () => {
    const doc = createBlankDocument('Inline Edit Test');
    doc.document.children = [
      { id: 'heading-1', type: 'heading', props: { text: 'Direct Heading Edit', level: 1 } },
      { id: 'text-1', type: 'text', props: { content: 'Direct Text Edit' } },
      { id: 'button-1', type: 'button', props: { label: 'Direct Button Edit' } },
    ];

    const editorHtml = renderToString(
      <KubuildRenderer document={doc} registry={registry} mode="editor" selectedNodeId="heading-1" />
    );
    expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
    expect(editorHtml).toContain('Direct Heading Edit');
    expect(editorHtml).toContain('Direct Text Edit');
    expect(editorHtml).toContain('Direct Button Edit');

    const runtimeHtml = renderToString(
      <KubuildRenderer document={doc} registry={registry} mode="runtime" />
    );
    expect(runtimeHtml.toLowerCase()).not.toContain('contenteditable="true"');
    expect(runtimeHtml).toContain('Direct Heading Edit');
  });

  describe('STORA-190: list and list-item rendering', () => {
    it('renders unordered list <ul> and <li> semantic elements with default props', () => {
      const doc = createBlankDocument('List Test');
      doc.document.children = [
        {
          id: 'list-1',
          type: 'list',
          props: { tag: 'ul', listStyleType: 'disc' },
          children: [
            { id: 'item-1', type: 'list-item', props: { text: 'Item 1' } },
            { id: 'item-2', type: 'list-item', props: { text: 'Item 2' } },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);
      expect(html).toContain('<ul');
      expect(html).toContain('id="list-1"');
      expect(html).toContain('data-list-style="disc"');
      expect(html).toContain('list-style-type:disc');
      expect(html).toContain('<li');
      expect(html).toContain('id="item-1"');
      expect(html).toContain('Item 1');
      expect(html).toContain('id="item-2"');
      expect(html).toContain('Item 2');
    });

    it('renders ordered list <ol> with decimal style', () => {
      const doc = createBlankDocument('Ordered List Test');
      doc.document.children = [
        {
          id: 'list-ordered',
          type: 'list',
          props: { tag: 'ol', listStyleType: 'decimal' },
          children: [
            { id: 'item-1', type: 'list-item', props: { text: 'Step 1' } },
            { id: 'item-2', type: 'list-item', props: { text: 'Step 2' } },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);
      expect(html).toContain('<ol');
      expect(html).toContain('id="list-ordered"');
      expect(html).toContain('list-style-type:decimal');
      expect(html).toContain('Step 1');
      expect(html).toContain('Step 2');
    });

    it('renders custom-icon list with listStyleType none', () => {
      const doc = createBlankDocument('Custom Icon List Test');
      doc.document.children = [
        {
          id: 'list-custom',
          type: 'list',
          props: { tag: 'ul', listStyleType: 'custom-icon' },
          children: [
            { id: 'item-1', type: 'list-item', props: { text: 'Feature item' } },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);
      expect(html).toContain('data-list-style="custom-icon"');
      expect(html).toContain('list-style-type:none');
    });

    it('renders list-item with child components (Button, Text, nested List)', () => {
      const doc = createBlankDocument('List Item Children Test');
      doc.document.children = [
        {
          id: 'list-main',
          type: 'list',
          props: { tag: 'ul' },
          children: [
            {
              id: 'item-with-children',
              type: 'list-item',
              props: { text: 'Parent Item: ' },
              children: [
                { id: 'btn-child', type: 'button', props: { label: 'Clickable Child' } },
                {
                  id: 'nested-list',
                  type: 'list',
                  props: { tag: 'ol' },
                  children: [
                    { id: 'nested-item-1', type: 'list-item', props: { text: 'Nested 1' } },
                  ],
                },
              ],
            },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);
      expect(html).toContain('Parent Item:');
      expect(html).toContain('Clickable Child');
      expect(html).toContain('<ol');
      expect(html).toContain('Nested 1');
    });

    it('supports inline editing in editor mode for list-item', () => {
      const doc = createBlankDocument('Editable List Item Test');
      doc.document.children = [
        {
          id: 'list-edit',
          type: 'list',
          children: [
            { id: 'item-edit', type: 'list-item', props: { text: 'Editable List Item' } },
          ],
        },
      ];

      const editorHtml = renderToString(
        <KubuildRenderer document={doc} registry={registry} mode="editor" selectedNodeId="item-edit" />
      );
      expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
      expect(editorHtml).toContain('Editable List Item');
      expect(editorHtml).toContain('data-kubuild-node="item-edit"');
    });
  });

  describe('STORA-191: Table, table-row, and table-cell rendering', () => {
    it('renders semantic table markup with header (th) and data (td) cells', () => {
      const doc = createBlankDocument('Table Test');
      doc.document.children = [
        {
          id: 'tbl-1',
          type: 'table',
          props: { striped: true, bordered: true, compact: false },
          children: [
            {
              id: 'row-head',
              type: 'table-row',
              children: [
                { id: 'th-1', type: 'table-cell', props: { tag: 'th', text: 'Product' } },
                { id: 'th-2', type: 'table-cell', props: { tag: 'th', text: 'Price' } },
              ],
            },
            {
              id: 'row-data',
              type: 'table-row',
              children: [
                { id: 'td-1', type: 'table-cell', props: { tag: 'td', text: 'Standard' } },
                { id: 'td-2', type: 'table-cell', props: { tag: 'td', text: '$10' } },
              ],
            },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);
      expect(html).toContain('<table');
      expect(html).toContain('id="tbl-1"');
      expect(html).toContain('data-striped="true"');
      expect(html).toContain('data-bordered="true"');
      expect(html).toContain('<tr');
      expect(html).toContain('id="row-head"');
      expect(html).toContain('<th');
      expect(html).toContain('Product');
      expect(html).toContain('Price');
      expect(html).toContain('<td');
      expect(html).toContain('Standard');
      expect(html).toContain('$10');
    });

    it('supports colSpan and rowSpan props on table-cell', () => {
      const doc = createBlankDocument('Spanning Table Test');
      doc.document.children = [
        {
          id: 'tbl-span',
          type: 'table',
          children: [
            {
              id: 'row-1',
              type: 'table-row',
              children: [
                { id: 'th-span', type: 'table-cell', props: { tag: 'th', text: 'Full Header', colSpan: 2 } },
              ],
            },
            {
              id: 'row-2',
              type: 'table-row',
              children: [
                { id: 'td-rowspan', type: 'table-cell', props: { tag: 'td', text: 'Merged Row', rowSpan: 2 } },
                { id: 'td-side', type: 'table-cell', props: { tag: 'td', text: 'Side' } },
              ],
            },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} />);
      expect(html.toLowerCase()).toContain('colspan="2"');
      expect(html.toLowerCase()).toContain('rowspan="2"');
      expect(html).toContain('Full Header');
      expect(html).toContain('Merged Row');
    });

    it('renders child components inside table-cell and supports inline text editing', () => {
      const doc = createBlankDocument('Cell Children Test');
      doc.document.children = [
        {
          id: 'tbl-children',
          type: 'table',
          children: [
            {
              id: 'row-1',
              type: 'table-row',
              children: [
                {
                  id: 'cell-with-btn',
                  type: 'table-cell',
                  props: { text: 'Cell: ' },
                  children: [
                    { id: 'cell-btn', type: 'button', props: { label: 'Action' } },
                  ],
                },
              ],
            },
          ],
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('Cell:');
      expect(runtimeHtml).toContain('Action');

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" selectedNodeId="cell-with-btn" />);
      expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
    });
  });

  describe('STORA-192: Core Semantic Typography Elements', () => {
    it('renders paragraph (<p>) with clean typography styles and supports inline editing', () => {
      const doc = createBlankDocument('Paragraph Test');
      doc.document.children = [
        {
          id: 'p-1',
          type: 'paragraph',
          props: { text: 'Pure semantic paragraph.' },
          styles: { base: { color: '#334155', fontSize: '18px' } },
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('<p');
      expect(runtimeHtml).toContain('id="p-1"');
      expect(runtimeHtml).toContain('Pure semantic paragraph.');
      expect(runtimeHtml).toContain('color:#334155');
      expect(runtimeHtml).not.toContain('contenteditable');

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" selectedNodeId="p-1" />);
      expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
      expect(editorHtml).toContain('Pure semantic paragraph.');
    });

    it('renders link (<a>) with href, target, rel, safe URL sanitization, and editor mode support', () => {
      const doc = createBlankDocument('Link Test');
      doc.document.children = [
        {
          id: 'link-safe',
          type: 'link',
          props: {
            text: 'Visit Google',
            href: 'https://google.com',
            target: '_blank',
          },
        },
        {
          id: 'link-unsafe',
          type: 'link',
          props: {
            text: 'Unsafe Link',
            href: 'javascript:alert(1)',
            target: '_self',
            rel: 'nofollow',
          },
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('<a');
      expect(runtimeHtml).toContain('href="https://google.com"');
      expect(runtimeHtml).toContain('target="_blank"');
      expect(runtimeHtml).toContain('rel="noopener noreferrer"');
      expect(runtimeHtml).toContain('Visit Google');
      // javascript: is sanitized to '#'
      expect(runtimeHtml).toContain('href="#"');
      expect(runtimeHtml).toContain('rel="nofollow"');

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" selectedNodeId="link-safe" />);
      // In editor mode, href is omitted to avoid accidental navigation while editing
      expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
      expect(editorHtml).toContain('Visit Google');
    });

    it('renders blockquote (<blockquote>) with decorative border-left and cite support', () => {
      const doc = createBlankDocument('Blockquote Test');
      doc.document.children = [
        {
          id: 'quote-1',
          type: 'blockquote',
          props: {
            text: 'Simplicity is prerequisite for reliability.',
            cite: 'https://en.wikipedia.org/wiki/Edsger_W._Dijkstra',
          },
          styles: { base: { borderLeftWidth: '4px', borderLeftColor: '#3b82f6' } },
        },
        {
          id: 'quote-nested',
          type: 'blockquote',
          props: {
            text: 'Outer quote',
          },
          children: [
            { id: 'quote-inner-p', type: 'paragraph', props: { text: 'Nested paragraph inside blockquote' } },
          ],
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('<blockquote');
      expect(runtimeHtml).toContain('id="quote-1"');
      expect(runtimeHtml).toContain('cite="https://en.wikipedia.org/wiki/Edsger_W._Dijkstra"');
      expect(runtimeHtml).toContain('Simplicity is prerequisite for reliability.');
      expect(runtimeHtml).toContain('border-left-width:4px');
      expect(runtimeHtml).toContain('Nested paragraph inside blockquote');

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" selectedNodeId="quote-1" />);
      expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
    });

    it('renders badge (<span>) pill with status variant and inline editing', () => {
      const doc = createBlankDocument('Badge Test');
      doc.document.children = [
        {
          id: 'badge-1',
          type: 'badge',
          props: { text: 'Active', variant: 'success' },
          styles: { base: { borderRadius: '9999px', backgroundColor: '#dcfce7', color: '#166534' } },
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('<span');
      expect(runtimeHtml).toContain('id="badge-1"');
      expect(runtimeHtml).toContain('data-variant="success"');
      expect(runtimeHtml).toContain('Active');
      expect(runtimeHtml).toContain('border-radius:9999px');

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" selectedNodeId="badge-1" />);
      expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
      expect(editorHtml).toContain('Active');
    });

    it('renders code-block (<pre><code>) with dark theme and monospace font', () => {
      const doc = createBlankDocument('CodeBlock Test');
      doc.document.children = [
        {
          id: 'code-1',
          type: 'code-block',
          props: {
            code: 'function hello() {\n  return "world";\n}',
            language: 'typescript',
          },
          styles: { base: { backgroundColor: '#1e293b', color: '#f8fafc' } },
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('<pre');
      expect(runtimeHtml).toContain('id="code-1"');
      expect(runtimeHtml).toContain('data-language="typescript"');
      expect(runtimeHtml).toContain('<code');
      expect(runtimeHtml).toContain('class="language-typescript"');
      expect(runtimeHtml).toContain('function hello()');
      expect(runtimeHtml).toContain('background-color:#1e293b');

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" />);
      expect(editorHtml.toLowerCase()).toContain('contenteditable="true"');
      expect(editorHtml).toContain('function hello()');
    });
  });

  describe('STORA-194: Video, Icon, and HTML Embed Rendering', () => {
    it('renders native HTML5 video with poster, controls, and aspect ratio', () => {
      const doc = createBlankDocument('HTML5 Video Test');
      doc.document.children = [
        {
          id: 'video-html5',
          type: 'video',
          props: {
            src: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
            poster: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=800',
            controls: true,
            autoplay: false,
            loop: true,
            muted: true,
            aspectRatio: '16:9',
          },
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(html).toContain('<video');
      expect(html).toContain('id="video-html5"');
      expect(html).toContain('src="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"');
      expect(html).toContain('poster="https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=800"');
      expect(html).toContain('controls=""');
      expect(html).toContain('loop=""');
      expect(html).toContain('muted=""');
      expect(html).toContain('aspect-ratio:16 / 9');
    });

    it('renders YouTube video iframe with auto-detection and query parameters', () => {
      const doc = createBlankDocument('YouTube Video Test');
      doc.document.children = [
        {
          id: 'video-yt',
          type: 'video',
          props: {
            src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            autoplay: true,
            muted: true,
          },
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(html).toContain('data-video-provider="youtube"');
      expect(html).toContain('<iframe');
      expect(html).toContain('src="https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1&amp;loop=0&amp;mute=1&amp;controls=1"');
      expect(html.toLowerCase()).toContain('allowfullscreen');
    });

    it('renders Vimeo video iframe with auto-detection', () => {
      const doc = createBlankDocument('Vimeo Video Test');
      doc.document.children = [
        {
          id: 'video-vimeo',
          type: 'video',
          props: {
            src: 'https://vimeo.com/76979871',
            autoplay: false,
            loop: true,
          },
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(html).toContain('data-video-provider="vimeo"');
      expect(html).toContain('<iframe');
      expect(html).toContain('src="https://player.vimeo.com/video/76979871?autoplay=0&amp;loop=1&amp;muted=0"');
    });

    it('renders Lucide icons dynamically with color, size, and stroke width', () => {
      const doc = createBlankDocument('Lucide Icon Test');
      doc.document.children = [
        {
          id: 'icon-heart',
          type: 'icon',
          props: {
            name: 'heart',
            size: 36,
            color: '#ef4444',
            strokeWidth: 2.5,
          },
        },
        {
          id: 'icon-arrow',
          type: 'icon',
          props: {
            name: 'arrow-right',
            size: 20,
            color: '#3b82f6',
          },
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(html).toContain('id="icon-heart"');
      expect(html).toContain('data-icon-name="heart"');
      expect(html).toContain('width="36"');
      expect(html).toContain('height="36"');
      expect(html).toContain('stroke="#ef4444"');

      expect(html).toContain('id="icon-arrow"');
      expect(html).toContain('data-icon-name="arrow-right"');
      expect(html).toContain('width="20"');
      expect(html).toContain('stroke="#3b82f6"');
    });

    it('renders html-embed with sanitized HTML in runtime and editor placeholder when empty', () => {
      const doc = createBlankDocument('HTML Embed Test');
      doc.document.children = [
        {
          id: 'embed-custom',
          type: 'html-embed',
          props: {
            html: '<div class="custom-card"><h3>Widget Header</h3><p>Widget Description</p><script>alert("hack")</script></div>',
          },
        },
        {
          id: 'embed-empty',
          type: 'html-embed',
          props: {
            html: '',
          },
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('class="custom-card"');
      expect(runtimeHtml).toContain('Widget Header');
      expect(runtimeHtml).toContain('Widget Description');
      // Script tags MUST be stripped
      expect(runtimeHtml).not.toContain('<script');
      expect(runtimeHtml).not.toContain('alert("hack")');

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" />);
      expect(editorHtml).toContain('HTML Embed');
      expect(editorHtml).toContain('Click to configure HTML code in Inspector Panel');
    });

    it('isolates custom HTML embed styles and scopes body selectors to prevent leaking into editor', () => {
      const doc = createBlankDocument('HTML Embed Style Isolation');
      doc.document.children = [
        {
          id: 'embed-hero',
          type: 'html-embed',
          props: {
            html: `<!DOCTYPE html>
<html lang="id">
<head>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: Inter; background: #0a0a0a; color: #fff; }
    .badge { border-radius: 999px; }
    .btn { padding: 14px 22px; }
  </style>
</head>
<body>
  <section class="hero">
    <div class="badge">Build something</div>
    <h1>Turn your ideas into reality</h1>
  </section>
</body>
</html>`,
          },
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      // Verify Declarative Shadow DOM root template exists
      expect(html).toContain('shadowrootmode="open"');
      expect(html).toContain(':host { display: block; }');
      expect(html).toContain(':host, body { font-family: Inter; background: #0a0a0a; color: #fff; }');
      expect(html).toContain('Turn your ideas into reality');
    });
  });

  describe('STORA-195: Form Controls Rendering (form, input, textarea, select, checkbox, radio)', () => {
    it('renders a complete contact form with input, textarea, select, checkbox, radio, and submit button', () => {
      const doc = createBlankDocument('Contact Form Page');
      doc.document.children = [
        {
          id: 'contact-form-1',
          type: 'form',
          props: {
            name: 'contact_sales',
            action: 'https://example.com/api/contact',
            method: 'POST',
            target: '_blank',
            autoComplete: 'on',
          },
          children: [
            {
              id: 'input-name',
              type: 'input',
              props: {
                name: 'fullname',
                type: 'text',
                placeholder: 'Full Name',
                required: true,
              },
            },
            {
              id: 'input-email',
              type: 'input',
              props: {
                name: 'email',
                type: 'email',
                placeholder: 'user@example.com',
                required: true,
              },
            },
            {
              id: 'select-subject',
              type: 'select',
              props: {
                name: 'subject',
                placeholder: 'Select a subject...',
                options: [
                  { label: 'General Inquiry', value: 'general' },
                  { label: 'Technical Support', value: 'support' },
                  { label: 'Billing Issue', value: 'billing' },
                ],
                required: true,
              },
            },
            {
              id: 'textarea-message',
              type: 'textarea',
              props: {
                name: 'message',
                placeholder: 'How can we help?',
                rows: 6,
                required: true,
              },
            },
            {
              id: 'checkbox-terms',
              type: 'checkbox',
              props: {
                name: 'agree_terms',
                label: 'I accept the privacy policy',
                value: 'yes',
                defaultChecked: true,
                required: true,
              },
            },
            {
              id: 'radio-priority-high',
              type: 'radio',
              props: {
                name: 'priority',
                label: 'High Priority',
                value: 'high',
                defaultChecked: false,
              },
            },
            {
              id: 'btn-submit',
              type: 'button',
              props: {
                label: 'Submit Inquiry',
                buttonType: 'submit',
                variant: 'primary',
              },
            },
          ],
        },
      ];

      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);

      // Form validation
      expect(runtimeHtml).toContain('<form');
      expect(runtimeHtml).toContain('action="https://example.com/api/contact"');
      expect(runtimeHtml).toContain('method="POST"');
      expect(runtimeHtml).toContain('name="contact_sales"');
      expect(runtimeHtml).toContain('target="_blank"');
      expect(runtimeHtml).toContain('autoComplete="on"');

      // Inputs
      expect(runtimeHtml).toContain('type="text"');
      expect(runtimeHtml).toContain('placeholder="Full Name"');
      expect(runtimeHtml).toContain('type="email"');
      expect(runtimeHtml).toContain('placeholder="user@example.com"');

      // Select
      expect(runtimeHtml).toContain('<select');
      expect(runtimeHtml).toContain('Select a subject...');
      expect(runtimeHtml).toContain('value="general"');
      expect(runtimeHtml).toContain('General Inquiry');
      expect(runtimeHtml).toContain('Technical Support');

      // Textarea
      expect(runtimeHtml).toContain('<textarea');
      expect(runtimeHtml).toContain('rows="6"');
      expect(runtimeHtml).toContain('placeholder="How can we help?"');

      // Checkbox & Radio
      expect(runtimeHtml).toContain('type="checkbox"');
      expect(runtimeHtml).toContain('I accept the privacy policy');
      expect(runtimeHtml).toContain('checked=""');
      expect(runtimeHtml).toContain('type="radio"');
      expect(runtimeHtml).toContain('High Priority');

      // Button submit
      expect(runtimeHtml).toContain('type="submit"');
      expect(runtimeHtml).toContain('Submit Inquiry');
    });

    it('renders form and controls safely in editor mode', () => {
      const doc = createBlankDocument('Editor Form Page');
      doc.document.children = [
        {
          id: 'editor-form',
          type: 'form',
          props: {
            name: 'test_form',
            action: 'https://example.com/submit',
          },
          children: [
            {
              id: 'test-input',
              type: 'input',
              props: { name: 'phone', type: 'tel', placeholder: '+1 234 567 890' },
            },
            {
              id: 'test-btn',
              type: 'button',
              props: { label: 'Submit', buttonType: 'submit' },
            },
          ],
        },
      ];

      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" />);
      expect(editorHtml).toContain('<form');
      // In editor mode, action should NOT trigger navigation
      expect(editorHtml).not.toContain('action="https://example.com/submit"');
      expect(editorHtml).toContain('type="tel"');
      expect(editorHtml).toContain('type="button"'); // Buttons inside editor use type="button" to prevent form submit refresh
    });
  });

  describe('Flex Frame, CSS Grid Container, and Effect Rendering', () => {
    const registry = createDefaultComponentRegistry();

    it('renders flex frame containers with Auto Layout styles in runtime and editor modes', () => {
      const doc = createBlankDocument('Flex Layout Page');
      doc.document.children = [
        {
          id: 'flex-frame-1',
          type: 'flex',
          props: { ariaLabel: 'Auto Layout Container' },
          styles: {
            base: {
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              padding: '24px',
              backgroundColor: '#f8fafc',
            },
          },
          children: [
            {
              id: 'btn-child',
              type: 'button',
              props: { label: 'Submit Now' },
              styles: { base: { width: 'fit-content' } },
            },
            {
              id: 'text-child',
              type: 'text',
              props: { content: 'Auto layout item description' },
              styles: { base: { width: 'fill' } },
            },
          ],
        },
      ];

      // Runtime Mode
      const runtimeHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(runtimeHtml).toContain('data-kubuild-node="flex-frame-1"');
      expect(runtimeHtml).toContain('aria-label="Auto Layout Container"');
      expect(runtimeHtml).toContain('display:flex');
      expect(runtimeHtml).toContain('flex-direction:column');
      expect(runtimeHtml).toContain('gap:16px');
      expect(runtimeHtml).not.toContain('Unknown Component');

      // Editor Mode
      const editorHtml = renderToString(<KubuildRenderer document={doc} registry={registry} mode="editor" />);
      expect(editorHtml).toContain('data-kubuild-node="flex-frame-1"');
      expect(editorHtml).not.toContain('Unknown Component: flex');
      expect(editorHtml).toContain('Submit Now');
    });

    it('renders grid containers with CSS Grid columns and child placement styles', () => {
      const doc = createBlankDocument('Grid Layout Page');
      doc.document.children = [
        {
          id: 'grid-frame-1',
          type: 'grid',
          props: { ariaLabel: 'Dashboard Grid' },
          styles: {
            base: {
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 20,
            },
          },
          children: [
            {
              id: 'card-1',
              type: 'container',
              styles: {
                base: {
                  colSpan: 2,
                  rowSpan: 1,
                  backgroundColor: '#ffffff',
                },
              },
              children: [
                { id: 'card-1-text', type: 'text', props: { content: 'Wide Card' } },
              ],
            },
            {
              id: 'card-2',
              type: 'container',
              styles: {
                base: {
                  colSpan: 1,
                  backgroundColor: '#f1f5f9',
                },
              },
              children: [
                { id: 'card-2-text', type: 'text', props: { content: 'Side Card' } },
              ],
            },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(html).toContain('data-kubuild-node="grid-frame-1"');
      expect(html).toContain('aria-label="Dashboard Grid"');
      expect(html).toContain('display:grid');
      expect(html).toContain('grid-template-columns:repeat(3, minmax(0, 1fr))');
      expect(html).toContain('gap:20px');
      expect(html).toContain('grid-column:span 2');
      expect(html).toContain('grid-row:span 1');
      expect(html).not.toContain('Unknown Component');
    });

    it('renders containers with backdrop blur, 4-corner border radius, and gradients', () => {
      const doc = createBlankDocument('Effects Page');
      doc.document.children = [
        {
          id: 'glass-card',
          type: 'container',
          styles: {
            base: {
              backdropBlur: 12,
              borderTopLeftRadius: 16,
              borderTopRightRadius: 16,
              borderBottomRightRadius: 4,
              borderBottomLeftRadius: 4,
              gradient: 'linear-gradient(135deg, rgba(255,255,255,0.8), rgba(255,255,255,0.2))',
            },
          },
          children: [
            { id: 'glass-text', type: 'text', props: { content: 'Glassmorphism Card' } },
          ],
        },
      ];

      const html = renderToString(<KubuildRenderer document={doc} registry={registry} mode="runtime" />);
      expect(html).toContain('backdrop-filter:blur(12px)');
      expect(html).toContain('border-top-left-radius:16px');
      expect(html).toContain('border-top-right-radius:16px');
      expect(html).toContain('border-bottom-right-radius:4px');
      expect(html).toContain('border-bottom-left-radius:4px');
      expect(html).toContain('background-image:linear-gradient(135deg, rgba(255,255,255,0.8), rgba(255,255,255,0.2))');
    });
  });

  describe('Modal-Aware Node Visibility & Toggle Support', () => {
    it('hides node when modalId is specified and modal is closed, shows it when opened', () => {
      const doc = createBlankDocument('Modal Visibility Page');
      doc.document.children = [
        {
          id: 'mobile-nav-drawer',
          type: 'flex',
          props: { modalId: 'mobile-nav-drawer' },
          styles: {
            base: {
              display: 'flex',
              flexDirection: 'column',
            },
          },
          children: [
            { id: 'link-1', type: 'link', props: { text: 'Home', href: '#' } },
          ],
        },
      ];

      modalManager.closeModal('mobile-nav-drawer');

      // 1. Closed state: display is overridden to 'none'
      const htmlClosed = renderToString(
        <KubuildRenderer document={doc} registry={registry} mode="runtime" />
      );
      expect(htmlClosed).toContain('display:none');

      // 2. Open state: display renders its regular style ('flex')
      modalManager.openModal('mobile-nav-drawer');
      const htmlOpen = renderToString(
        <KubuildRenderer document={doc} registry={registry} mode="runtime" />
      );
      expect(htmlOpen).toContain('display:flex');
      expect(htmlOpen).not.toContain('display:none');

      modalManager.closeModal('mobile-nav-drawer');
    });

    it('renders button activeLabel when modal is open and reverts to label when closed', () => {
      const doc = createBlankDocument('Button ActiveLabel Page');
      doc.document.children = [
        {
          id: 'hamburger-btn',
          type: 'button',
          props: {
            label: '☰',
            activeLabel: '✕',
            modalId: 'test-drawer',
          },
        },
      ];

      modalManager.closeModal('test-drawer');

      // Closed -> label '☰', button remains visible (NOT display:none)
      const htmlClosed = renderToString(
        <KubuildRenderer document={doc} registry={registry} mode="runtime" />
      );
      expect(htmlClosed).toContain('☰');
      expect(htmlClosed).not.toContain('✕');
      expect(htmlClosed).not.toContain('display:none');

      // Open -> activeLabel '✕'
      modalManager.openModal('test-drawer');
      const htmlOpen = renderToString(
        <KubuildRenderer document={doc} registry={registry} mode="runtime" />
      );
      expect(htmlOpen).toContain('✕');

      modalManager.closeModal('test-drawer');
    });

    it('renders Navbar starter block in mobile viewport with visible hamburger and toggleable dropdown', () => {
      const navbarBlock = STARTER_BLOCKS.find((b) => b.id === 'navbar')!;
      const tree = navbarBlock.createNodeTree();

      const doc = createBlankDocument('Navbar Mobile Test');
      doc.document.children = [tree];

      modalManager.closeModal('mobile-nav-drawer');

      // 1. Mobile viewport: closed state
      const htmlClosed = renderToString(
        <KubuildRenderer document={doc} registry={registry} viewport="mobile" mode="runtime" />
      );
      // Hamburger button must be rendered with display:inline-flex and label '☰'
      expect(htmlClosed).toContain('☰');
      expect(htmlClosed).toContain('display:inline-flex');
      // Dropdown menu must be hidden (display:none)
      expect(htmlClosed).toContain('display:none');

      // 2. Open state: user clicked hamburger button
      modalManager.openModal('mobile-nav-drawer');
      const htmlOpen = renderToString(
        <KubuildRenderer document={doc} registry={registry} viewport="mobile" mode="runtime" />
      );
      // Button changes to '✕'
      expect(htmlOpen).toContain('✕');
      // Mobile dropdown links ('Home', 'Features', 'Pricing') are visible
      expect(htmlOpen).toContain('Features');

      modalManager.closeModal('mobile-nav-drawer');
    });
  });
});



