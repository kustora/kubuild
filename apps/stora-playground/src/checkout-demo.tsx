/**
 * STORA-668 demo: a host-owned `custom.checkout` block whose `productIds` prop is edited with a
 * host inspector control (`productPicker`) passed to `KubuildEditor` via `customFieldControls`.
 * The picker fetches a fake catalog with a delay, like a real host API would.
 */
import React, { useEffect, useState } from 'react';
import type { BlockDefinition, ComponentRegistry } from '@kubuild/components';
import { defaultGenId } from '@kubuild/components';
import type { CustomFieldControlProps, CustomFieldControls } from '@kubuild/editor';
import type { CustomRendererProps } from '@kubuild/renderer';

interface DemoProduct {
  productId: string;
  name: string;
  priceLabel: string;
}

const DEMO_CATALOG: DemoProduct[] = [
  { productId: 'prod-serum', name: 'Brightening Serum 30ml', priceLabel: 'Rp149.000' },
  { productId: 'prod-toner', name: 'Hydrating Toner 100ml', priceLabel: 'Rp89.000' },
  { productId: 'prod-sunscreen', name: 'Daily Sunscreen SPF50', priceLabel: 'Rp119.000' },
  { productId: 'prod-cleanser', name: 'Gentle Cleanser 150ml', priceLabel: 'Rp79.000' },
  { productId: 'prod-bundle', name: 'Glow Bundle (4 items)', priceLabel: 'Rp399.000' },
];

const CATALOG_DELAY_MS = 600;

function fetchDemoCatalog(query: string): Promise<DemoProduct[]> {
  const needle = query.trim().toLowerCase();
  return new Promise((resolve) => {
    setTimeout(
      () => resolve(DEMO_CATALOG.filter((product) => product.name.toLowerCase().includes(needle))),
      CATALOG_DELAY_MS,
    );
  });
}

function toProductIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

/** Inspector control: searchable, delayed product list with checkboxes. */
const DemoProductPicker: React.FC<CustomFieldControlProps> = ({ value, onChange }) => {
  const selectedIds = toProductIds(value);
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<DemoProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCancelled = false;
    setProducts(null);
    fetchDemoCatalog(query).then((result) => {
      if (!isCancelled) setProducts(result);
    });
    return () => {
      isCancelled = true;
    };
  }, [query]);

  const toggle = (productId: string) => {
    const next = selectedIds.includes(productId)
      ? selectedIds.filter((id) => id !== productId)
      : [...selectedIds, productId];
    const result = onChange(next);
    setError(result.success ? null : (result.error ?? 'Invalid selection.'));
  };

  return (
    <div className="flex flex-col gap-2">
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search products…"
        className="w-full text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5"
      />
      <div className="max-h-48 overflow-auto rounded border border-slate-200">
        {products === null ? (
          <p className="p-2 text-xs text-slate-500">Loading catalog…</p>
        ) : products.length === 0 ? (
          <p className="p-2 text-xs text-slate-500">No products match.</p>
        ) : (
          products.map((product) => (
            <label
              key={product.productId}
              className="flex items-center gap-2 px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selectedIds.includes(product.productId)}
                onChange={() => toggle(product.productId)}
              />
              <span className="flex-1 truncate">{product.name}</span>
              <span className="text-slate-500">{product.priceLabel}</span>
            </label>
          ))
        )}
      </div>
      <p className="text-[11px] text-slate-500">{selectedIds.length} selected</p>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
};

export const PLAYGROUND_FIELD_CONTROLS: CustomFieldControls = { productPicker: DemoProductPicker };

/**
 * The demo block (STORA-670): a preview with an inert button on the editor canvas, a working
 * (fake) order button on a live page. Mounted as its own component, so hooks are fine here.
 */
function CheckoutDemoRenderer({ props, styles, mode, onClick }: CustomRendererProps) {
  const [orderState, setOrderState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const isEditor = mode === 'editor';
  const placeOrder = () => {
    setOrderState('sending');
    setTimeout(() => setOrderState('sent'), CATALOG_DELAY_MS);
  };
  const selected = toProductIds(props.productIds)
    .map((id) => DEMO_CATALOG.find((product) => product.productId === id))
    .filter((product): product is DemoProduct => product !== undefined);
  return (
    <div
      onClick={onClick}
      style={{
        border: '1px solid #e2e8f0',
        borderRadius: 12,
        padding: 20,
        background: '#fff',
        ...styles,
      }}
    >
      <strong style={{ display: 'block', marginBottom: 12 }}>Checkout</strong>
      {selected.length === 0 ? (
        <p style={{ color: '#64748b', fontSize: 14, margin: 0 }}>Pick products in the inspector.</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>
          {selected.map((product) => (
            <li key={product.productId}>
              {product.name} — {product.priceLabel}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        disabled={isEditor || selected.length === 0 || orderState !== 'idle'}
        onClick={isEditor ? undefined : placeOrder}
        style={{ marginTop: 16, padding: '8px 16px', borderRadius: 8 }}
      >
        {orderState === 'sent'
          ? 'Order placed (demo)'
          : orderState === 'sending'
            ? 'Sending…'
            : 'Order now'}
      </button>
      {isEditor && (
        <p style={{ color: '#94a3b8', fontSize: 12, margin: '8px 0 0' }}>
          Preview — ordering works on the published page.
        </p>
      )}
    </div>
  );
}

export function registerCheckoutDemo(registry: ComponentRegistry): ComponentRegistry {
  registry.register({
    type: 'custom.checkout',
    label: 'Checkout (demo)',
    category: 'custom',
    acceptsChildren: false,
    defaultProps: { productIds: [] },
    propFields: [
      {
        name: 'productIds',
        label: 'Products',
        type: 'custom',
        control: 'productPicker',
        description: 'Products sold in this checkout block.',
      },
    ],
    validateProps: (props) =>
      Array.isArray(props.productIds) && props.productIds.every((id) => typeof id === 'string')
        ? true
        : ['productIds must be an array of product ids.'],
    renderer: CheckoutDemoRenderer,
  });
  return registry;
}

export const CHECKOUT_DEMO_BLOCK: BlockDefinition = {
  id: 'host-checkout-demo',
  name: 'Checkout (demo)',
  category: 'host-sales',
  categoryLabel: 'Host: Sales Sections',
  description: 'Host checkout block with a product picker in the inspector (STORA-668).',
  createNodeTree: (gen = defaultGenId) => ({
    id: gen('checkout'),
    type: 'custom.checkout',
    props: { productIds: [] },
    styles: {},
    children: [],
  }),
};
