// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { renderToString } from 'react-dom/server';
import { createDefaultComponentRegistry, type ComponentRegistry } from '@kubuild/components';
import { createBlankDocument, findNodeById, type Diagnostic } from '@kubuild/core';
import type { PageDocument } from '@kubuild/schema';
import { InspectorPanel } from '../src/components/panels/inspector-panel';
import {
  CustomFieldControlsContext,
  type CustomFieldControlProps,
  type CustomFieldControls,
} from '../src/components/panels/custom-field-control';
import { useEditorStore } from '../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createRegistry(control: string | null = 'productPicker'): ComponentRegistry {
  const registry = createDefaultComponentRegistry();
  registry.register({
    type: 'custom.checkout',
    label: 'Checkout',
    category: 'custom',
    defaultProps: { productIds: [] },
    propFields: [
      { name: 'productIds', label: 'Products', type: 'custom', control: control ?? undefined },
    ],
    validateProps: (props) =>
      Array.isArray(props.productIds) && props.productIds.every((id) => typeof id === 'string')
        ? true
        : ['productIds must be an array of product id strings.'],
  });
  return registry;
}

function seed(productIds: unknown = ['p-1']): PageDocument {
  const doc = createBlankDocument('Checkout');
  doc.document.children = [
    { id: 'checkout', type: 'custom.checkout', props: { productIds }, styles: {}, children: [] },
  ];
  useEditorStore.getState().setDocument(doc);
  useEditorStore.getState().selectNode('checkout');
  return useEditorStore.getState().document;
}

const productIdsOf = () =>
  findNodeById(useEditorStore.getState().document.document, 'checkout')?.props?.productIds;

let lastControlProps: CustomFieldControlProps | null = null;
const ProductPicker: React.FC<CustomFieldControlProps> = (props) => {
  lastControlProps = props;
  return <div data-testid="product-picker">{(props.value as string[]).join(',')}</div>;
};

describe('custom prop field controls (STORA-668)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    lastControlProps = null;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function renderInspector(element: React.ReactElement) {
    act(() => root.render(element));
  }

  it('renders the host control from context with the field, node, document and locale', () => {
    const registry = createRegistry();
    const doc = seed();
    renderInspector(
      <CustomFieldControlsContext.Provider value={{ productPicker: ProductPicker }}>
        <InspectorPanel registry={registry} document={doc} selectedNodeId="checkout" />
      </CustomFieldControlsContext.Provider>,
    );

    expect(container.querySelector('[data-testid="product-picker"]')?.textContent).toBe('p-1');
    expect(lastControlProps?.value).toEqual(['p-1']);
    expect(lastControlProps?.field).toMatchObject({ name: 'productIds', control: 'productPicker' });
    expect(lastControlProps?.node.id).toBe('checkout');
    expect(lastControlProps?.document).toBe(doc);
    expect(lastControlProps?.locale).toBe(useEditorStore.getState().locale);
  });

  it('prefers the InspectorPanel prop over context', () => {
    const registry = createRegistry();
    const doc = seed();
    const Other: React.FC<CustomFieldControlProps> = () => <div data-testid="other-picker" />;
    renderInspector(
      <CustomFieldControlsContext.Provider value={{ productPicker: ProductPicker }}>
        <InspectorPanel
          registry={registry}
          document={doc}
          selectedNodeId="checkout"
          customFieldControls={{ productPicker: Other }}
        />
      </CustomFieldControlsContext.Provider>,
    );
    expect(container.querySelector('[data-testid="other-picker"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="product-picker"]')).toBeNull();
  });

  it('commits onChange through UPDATE_PROPS: undoable and validated by validateProps', () => {
    const registry = createRegistry();
    seed();
    renderInspector(
      <InspectorPanel
        registry={registry}
        selectedNodeId="checkout"
        customFieldControls={{ productPicker: ProductPicker }}
      />,
    );

    let result: ReturnType<CustomFieldControlProps['onChange']> | undefined;
    act(() => {
      result = lastControlProps!.onChange(['p-1', 'p-2']);
    });
    expect(result).toEqual({ success: true });
    expect(productIdsOf()).toEqual(['p-1', 'p-2']);
    expect(container.querySelector('[data-testid="product-picker"]')?.textContent).toBe('p-1,p-2');

    act(() => {
      result = lastControlProps!.onChange([42]);
    });
    expect(result?.success).toBe(false);
    expect(result?.error).toContain('productIds must be an array of product id strings.');
    expect(productIdsOf()).toEqual(['p-1', 'p-2']);
    expect(container.textContent).toContain('productIds must be an array of product id strings.');

    act(() => useEditorStore.getState().undo());
    expect(productIdsOf()).toEqual(['p-1']);
  });

  it('shows the value read-only and reports UNKNOWN_FIELD_CONTROL when the control is not registered', () => {
    const registry = createRegistry();
    const doc = seed();
    const onDiagnostic = vi.fn<(diagnostic: Diagnostic) => void>();
    renderInspector(
      <InspectorPanel
        registry={registry}
        document={doc}
        selectedNodeId="checkout"
        onDiagnostic={onDiagnostic}
      />,
    );

    const fallback = container.querySelector('[data-testid="custom-field-fallback"]');
    expect(fallback?.querySelector('pre')?.textContent).toBe(JSON.stringify(['p-1'], null, 2));
    expect(fallback?.querySelector('textarea, input')).toBeNull();
    expect(onDiagnostic).toHaveBeenCalledTimes(1);
    expect(onDiagnostic.mock.calls[0][0]).toMatchObject({
      code: 'UNKNOWN_FIELD_CONTROL',
      nodeId: 'checkout',
      componentType: 'custom.checkout',
      propName: 'productIds',
      control: 'productPicker',
    });
  });

  it('treats a custom field without a control id as unknown', () => {
    const registry = createRegistry(null);
    const doc = seed();
    const onDiagnostic = vi.fn<(diagnostic: Diagnostic) => void>();
    renderInspector(
      <InspectorPanel
        registry={registry}
        document={doc}
        selectedNodeId="checkout"
        onDiagnostic={onDiagnostic}
        customFieldControls={{ productPicker: ProductPicker }}
      />,
    );
    expect(container.querySelector('[data-testid="custom-field-fallback"]')).not.toBeNull();
    expect(onDiagnostic.mock.calls[0][0]).toMatchObject({
      code: 'UNKNOWN_FIELD_CONTROL',
      control: undefined,
    });
  });

  it('does not resolve control ids from the object prototype', () => {
    const registry = createRegistry('toString');
    const doc = seed();
    renderInspector(
      <InspectorPanel
        registry={registry}
        document={doc}
        selectedNodeId="checkout"
        customFieldControls={{ productPicker: ProductPicker }}
      />,
    );
    expect(container.querySelector('[data-testid="custom-field-fallback"]')).not.toBeNull();
  });

  it('catches a throwing control per field, reports FIELD_CONTROL_ERROR and keeps the inspector alive', () => {
    const registry = createRegistry();
    const doc = seed();
    const onDiagnostic = vi.fn<(diagnostic: Diagnostic) => void>();
    const Broken: CustomFieldControls[string] = () => {
      throw new Error('catalog unavailable');
    };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      renderInspector(
        <InspectorPanel
          registry={registry}
          document={doc}
          selectedNodeId="checkout"
          onDiagnostic={onDiagnostic}
          customFieldControls={{ productPicker: Broken }}
        />,
      );
    } finally {
      consoleError.mockRestore();
    }

    expect(container.querySelector('[data-testid="custom-field-fallback"]')).not.toBeNull();
    // The rest of the inspector (e.g. the props accordion header) still renders.
    expect(container.textContent).toContain('Checkout');
    const errorDiagnostic = onDiagnostic.mock.calls
      .map(([d]) => d)
      .find((d) => d.code === 'FIELD_CONTROL_ERROR');
    expect(errorDiagnostic).toMatchObject({
      nodeId: 'checkout',
      propName: 'productIds',
      control: 'productPicker',
    });
    expect(errorDiagnostic?.message).toContain('catalog unavailable');
  });

  it('server-renders the host control (no window needed)', () => {
    const registry = createRegistry();
    const doc = seed();
    const html = renderToString(
      <InspectorPanel
        registry={registry}
        document={doc}
        selectedNodeId="checkout"
        customFieldControls={{ productPicker: ProductPicker }}
      />,
    );
    expect(html).toContain('data-testid="product-picker"');
  });
});
