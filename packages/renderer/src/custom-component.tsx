import React, { createContext, Suspense, useContext } from 'react';
import type { Node, PageDocument } from '@kubuild/schema';
import type { RenderContext } from './render-context.js';

/** Where a document is being rendered: the editor canvas or a live page. */
export type RenderMode = 'editor' | 'runtime';

const RenderModeContext = createContext<RenderMode>('runtime');

/**
 * The render mode of the surrounding `KubuildRenderer` (STORA-670). Custom components use
 * it to show a preview on the editor canvas (sample data, inert buttons, no API calls) and
 * the real thing on a live page. Outside a custom component it reads `'runtime'`.
 */
export function useRenderMode(): RenderMode {
  return useContext(RenderModeContext);
}

/** Props every custom component renderer (`ComponentDefinition.renderer`) receives. */
export interface CustomRendererProps {
  node: Node;
  document: PageDocument;
  /** The node's props with variable bindings resolved. */
  props: Record<string, unknown>;
  /** Resolved inline styles for the node's outer element. */
  styles: React.CSSProperties;
  context?: RenderContext;
  /** Rendered child nodes, when the definition accepts children. */
  children?: React.ReactNode;
  /** Wire to the outer element so selection (editor) and node actions (runtime) work. */
  onClick?: (event: React.MouseEvent) => void;
  /** Same value as `useRenderMode()`. */
  mode: RenderMode;
}

/** A renderer for `ComponentDefinition.renderer`: any React component taking `CustomRendererProps`. */
export type CustomComponentRenderer = React.ComponentType<CustomRendererProps>;

/** Function components, classes, and `memo` / `forwardRef` / `lazy` objects. */
export function isCustomComponentRenderer(value: unknown): value is CustomComponentRenderer {
  if (typeof value === 'function') return true;
  return typeof value === 'object' && value !== null && '$$typeof' in value;
}

/**
 * Shown while a custom component suspends, and in server-rendered HTML when it throws there:
 * the error boundary does not run on the server, so the throw switches just this component
 * to client rendering (where `ComponentErrorBoundary` reports it) instead of failing the page.
 */
function CustomComponentFallback({
  nodeId,
  componentType,
  mode,
}: {
  nodeId: string;
  componentType: string;
  mode: RenderMode;
}): React.ReactElement {
  if (mode === 'editor') {
    return (
      <div
        data-kubuild-node={nodeId}
        data-kubuild-pending={componentType}
        style={{
          padding: '12px 16px',
          border: '1px dashed #cbd5e1',
          borderRadius: '6px',
          color: '#64748b',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '13px',
        }}
      >
        Loading &lt;{componentType}&gt;…
      </div>
    );
  }
  return (
    <div
      data-kubuild-node={nodeId}
      data-kubuild-pending={componentType}
      style={{ display: 'none' }}
      aria-hidden="true"
    />
  );
}

export interface CustomComponentElementOptions extends Omit<CustomRendererProps, 'mode'> {
  renderer: CustomComponentRenderer;
  mode: RenderMode;
}

/**
 * Mounts a custom renderer as its own React element (STORA-670) — never calls it as a
 * function — so its hooks belong to it, not to `NodeRenderer`, and it can be hydrated.
 */
export function renderCustomComponentElement({
  renderer: CustomRenderer,
  mode,
  children,
  ...props
}: CustomComponentElementOptions): React.ReactElement {
  return (
    <RenderModeContext.Provider value={mode}>
      <Suspense
        fallback={
          <CustomComponentFallback
            nodeId={props.node.id}
            componentType={props.node.type}
            mode={mode}
          />
        }
      >
        <CustomRenderer {...props} mode={mode}>
          {children}
        </CustomRenderer>
      </Suspense>
    </RenderModeContext.Provider>
  );
}
