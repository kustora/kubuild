import React from 'react';
import {
  PageDocument,
  Node,
  isActionBinding,
} from '@kubuild/schema';
import { type ComponentRegistry, createDefaultComponentRegistry } from '@kubuild/components';
import {
  RenderContext,
  DEFAULT_RENDER_CONTEXT,
  RenderContextProvider,
  resolveActionPayload,
  dispatchAction,
  Diagnostic,
} from './render-context.js';
import { AlertTriangle } from 'lucide-react';
import {
  resolveNodeStyles,
  resolveBaseNodeStyles,
  collectStateStylesCss,
  collectResponsiveStylesCss,
  styleElementHtml,
  type ResponsiveMode,
} from './styles.js';
import { collectAnimationStylesCss } from './animation.js';
import { resolveRuntimeTheme, themeToCssProperties } from './theme.js';
import { ComponentErrorBoundary } from './error-boundary.js';
import { resolvePropsForNode } from './prop-resolution.js';
import { renderNodeContent } from './renderers/index.js';
import { ToastContainer } from './action-runners/toast-container.js';
import { useModal, modalManager, type ModalManager } from './action-runners/index.js';
import { executeNodeActions, useNodeLoadActions } from './action-dispatcher.js';
import { injectTrackingScripts } from './tracking/tracking-manager.js';
import { resolveTrackingConfig, type EffectRegistry } from '@kubuild/core';
import { useDocumentEffects } from './effects.js';
import { isLegacyActionResolvable } from './legacy-actions.js';

// Re-export all nodes and media utilities for backward compatibility
export * from './nodes/index.js';
export * from './renderers/index.js';

export interface KubuildRendererProps {
  document: PageDocument;
  registry?: ComponentRegistry;
  context?: RenderContext;
  /**
   * Preview a single viewport's styles (merged into inline styles). Passing it selects
   * `responsive: 'viewport'` unless `responsive` is set explicitly.
   */
  viewport?: 'desktop' | 'tablet' | 'mobile';
  mode?: 'editor' | 'runtime';
  /**
   * How `styles.desktop/tablet/mobile` are applied (STORA-540):
   * - `'css'`: base inline + scoped `@media` rules, so the real screen width decides
   *   (SSR-safe, no viewport guessing). Default for `mode="runtime"` without `viewport`.
   * - `'viewport'`: merge the layer named by `viewport` inline. Default for `mode="editor"`
   *   or whenever `viewport` is passed (device-frame previews).
   */
  responsive?: ResponsiveMode;
  className?: string;
  showToastContainer?: boolean;
  onNodeClick?: (nodeId: string, event: React.MouseEvent) => void;
  onDiagnostic?: (diagnostic: Diagnostic) => void;
  onActionDispatch?: (actionType: string, payload: Record<string, unknown> | undefined, nodeId: string) => void;
  onNodePropChange?: (nodeId: string, propName: string, value: unknown, isBlur?: boolean) => void;
  /**
   * Id of the currently-selected node (editor mode only). Typography/button/form-label
   * nodes only become `contentEditable` once they're already selected, so a first tap/click
   * always just selects instead of immediately opening edit mode underneath it.
   */
  selectedNodeId?: string | null;
  /**
   * Effect plugins (parallax, ...) the host provides (STORA-651). Without a registry, node
   * `effects` are kept in the document but never run.
   */
  effects?: EffectRegistry;
  /** Whether to run `effects`. Defaults to `mode === 'runtime'` — never while editing. */
  runEffects?: boolean;
}

export interface NodeRendererProps {
  node: Node;
  document: PageDocument;
  registry: ComponentRegistry;
  context?: RenderContext;
  viewport?: 'desktop' | 'tablet' | 'mobile';
  mode?: 'editor' | 'runtime';
  /**
   * `'css'` renders only the base layer inline; the caller must also emit
   * `collectResponsiveStylesCss(document)` (KubuildRenderer does). Defaults to `'viewport'`.
   */
  responsive?: ResponsiveMode;
  onNodeClick?: (nodeId: string, event: React.MouseEvent) => void;
  onDiagnostic?: (diagnostic: Diagnostic) => void;
  onActionDispatch?: (actionType: string, payload: Record<string, unknown> | undefined, nodeId: string) => void;
  onNodePropChange?: (nodeId: string, propName: string, value: unknown, isBlur?: boolean) => void;
  selectedNodeId?: string | null;
  /**
   * Suffix appended to the HTML `id` attribute (never to `data-kubuild-node`, the
   * canonical template-node reference) so a `collection` node's repeated child
   * template produces unique DOM ids per iteration instead of duplicates.
   */
  instanceSuffix?: string;
}

function useSafeModalOpen(modalId: string | undefined, manager: ModalManager): boolean {
  if (!modalId) return false;
  try {
    const r = React as unknown as Record<string, unknown>;
    const internals = (r.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
      r.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED) as Record<string, unknown> | undefined;
    const hasDispatcher = Boolean(
      internals &&
        (internals['H'] ||
          (internals['ReactCurrentDispatcher'] as Record<string, unknown> | undefined)?.['current']),
    );
    if (hasDispatcher) {
      const { isOpen } = useModal(modalId, manager);
      return isOpen;
    }
  } catch {
    // Fallback if called directly as function outside React tree
  }
  return manager.isModalOpen(modalId);
}

export function NodeRenderer({
  node,
  document,
  registry,
  context: propContext,
  viewport = 'desktop',
  mode = 'runtime',
  responsive = 'viewport',
  onNodeClick,
  onDiagnostic,
  onActionDispatch,
  onNodePropChange,
  selectedNodeId,
  instanceSuffix = '',
}: NodeRendererProps): React.ReactElement {
  const context = propContext || DEFAULT_RENDER_CONTEXT;
  const styles =
    responsive === 'css' ? resolveBaseNodeStyles(node.styles) : resolveNodeStyles(node.styles, viewport);
  const props = node.props || {};
  const definition = registry.get(node.type);
  const domId = instanceSuffix ? `${node.id}${instanceSuffix}` : node.id;
  const { props: resolvedProps, diagnostics } = resolvePropsForNode(node, definition, context);

  diagnostics.forEach((diagnostic) => {
    onDiagnostic?.(diagnostic);
    context?.onDiagnostic?.(diagnostic);
  });

  // Execute `load` lifecycle action pipelines on component mount
  useNodeLoadActions(node, {
    document,
    context,
    onDiagnostic,
    onActionDispatch,
    mode,
  });

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onNodeClick) {
      onNodeClick(node.id, e);
    }

    // 1. Execute modern ActionPipeline[] for 'click' trigger
    if (node.actions && node.actions.length > 0 && !props.disabled) {
      await executeNodeActions({
        node,
        trigger: 'click',
        document,
        context,
        onDiagnostic,
        onActionDispatch,
        mode,
      });
    }

    // 2. Backward compatibility: dispatch legacy single props.action
    if (props.action && !props.disabled) {
      dispatchAction({
        action: props.action,
        nodeId: node.id,
        document,
        context,
        onDiagnostic,
        allowBuiltinHandlers: mode !== 'editor',
      });
      if (onActionDispatch && isActionBinding(props.action)) {
        onActionDispatch(props.action.type, resolveActionPayload(context, props.action.payload), node.id);
      }
    }
  };

  const childrenElements = node.children?.map((child: Node) => (
    <NodeRenderer
      key={`${child.id}${instanceSuffix}`}
      node={child}
      document={document}
      registry={registry}
      context={context}
      viewport={viewport}
      mode={mode}
      responsive={responsive}
      onNodeClick={onNodeClick}
      onDiagnostic={onDiagnostic}
      onActionDispatch={onActionDispatch}
      onNodePropChange={onNodePropChange}
      selectedNodeId={selectedNodeId}
      instanceSuffix={instanceSuffix}
    />
  ));

  const renderChildNode = (
    child: Node,
    childInstanceSuffix: string = '',
    itemContext: RenderContext = context,
  ) => (
    <NodeRenderer
      key={`${child.id}${instanceSuffix}${childInstanceSuffix}`}
      node={child}
      document={document}
      registry={registry}
      context={itemContext}
      viewport={viewport}
      mode={mode}
      responsive={responsive}
      onNodeClick={onNodeClick}
      onDiagnostic={onDiagnostic}
      onActionDispatch={onActionDispatch}
      onNodePropChange={onNodePropChange}
      selectedNodeId={selectedNodeId}
      instanceSuffix={`${instanceSuffix}${childInstanceSuffix}`}
    />
  );

  const modalId = (props.modalId || props.modalNodeId || props.targetModalId) as string | undefined;
  const modalManagerInstance =
    ((context as unknown as Record<string, unknown> | undefined)?.modalManager as ModalManager) || modalManager;
  const hasModalState = modalId ? modalManagerInstance.hasState(modalId) : false;
  const rawIsModalOpen = useSafeModalOpen(modalId, modalManagerInstance);
  // Fall back to the node's `defaultOpen` prop only when the manager has never seen this id,
  // so an untouched collapsible/modal can start open without a mutation-during-render hack.
  const isModalOpen = hasModalState ? rawIsModalOpen : Boolean(props.defaultOpen);

  const effectiveStyles: React.CSSProperties = { ...styles };
  // A plain container (e.g. a navbar's mobile dropdown) that's linked to a modalId toggle should hide
  // when closed in both editor and runtime mode, so clicking its trigger is visibly reactive while
  // editing, not just after publishing. Dedicated 'modal'/'drawer'/'collapsible' node types are excluded:
  // they render through interactive-renderers.tsx, which already forces itself open in editor mode so
  // its content stays editable — applying this gate on top of that would hide it again.
  const isDedicatedInteractiveNode = node.type === 'modal' || node.type === 'drawer' || node.type === 'collapsible';
  const isModalContainer =
    Boolean(props.modalId || props.modalNodeId) &&
    node.type !== 'button' &&
    node.type !== 'link' &&
    !isDedicatedInteractiveNode;
  if (isModalContainer && !isModalOpen) {
    effectiveStyles.display = 'none';
  }

  let content: React.ReactElement;
  try {
    content = renderNodeContent({
      node,
      document,
      registry,
      context,
      viewport,
      mode,
      styles: effectiveStyles,
      props,
      resolvedProps,
      definition,
      domId,
      childrenElements,
      handleClick,
      onNodeClick,
      onDiagnostic,
      onActionDispatch,
      onNodePropChange,
      selectedNodeId,
      instanceSuffix,
      isModalOpen,
      renderChildNode,
    });
  } catch (error) {
    if (mode === 'editor') {
      content = (
        <div
          data-kubuild-node={node.id}
          data-kubuild-error={node.type}
          style={{
            padding: '12px 16px',
            margin: '4px 0',
            backgroundColor: '#fef2f2',
            border: '1px solid #ef4444',
            borderRadius: '6px',
            color: '#b91c1c',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontSize: '13px',
            lineHeight: '1.4',
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertTriangle size={14} aria-hidden="true" />
            <span>Component Render Error: &lt;{node.type}&gt;</span>
          </div>
          <div style={{ fontSize: '11px', color: '#7f1d1d', wordBreak: 'break-all' }}>
            Node ID: <code>{node.id}</code> — {error instanceof Error ? error.message : String(error)}
          </div>
        </div>
      );
    } else {
      content = (
        <div
          data-kubuild-node={node.id}
          data-kubuild-error={node.type}
          style={{ display: 'none' }}
          aria-hidden="true"
        />
      );
    }
  }

  // Editor-only: make a legacy `props.action` that nothing will handle visible on the canvas,
  // instead of only surfacing UNKNOWN_ACTION through onDiagnostic when it is clicked.
  const unresolvedLegacyAction =
    mode === 'editor' && props.action && !props.disabled
      ? getUnresolvedLegacyActionType(props.action, context)
      : null;

  return (
    <ComponentErrorBoundary
      nodeId={node.id}
      componentType={node.type}
      mode={mode}
      onDiagnostic={onDiagnostic}
    >
      {unresolvedLegacyAction !== null ? (
        <>
          {content}
          <UnresolvedActionBadge nodeId={node.id} actionType={unresolvedLegacyAction} />
        </>
      ) : (
        content
      )}
    </ComponentErrorBoundary>
  );
}

function UnresolvedActionBadge({ nodeId, actionType }: { nodeId: string; actionType: string }): React.ReactElement {
  return (
    <span
      role="note"
      data-kubuild-diagnostic="UNKNOWN_ACTION"
      data-kubuild-diagnostic-node={nodeId}
      title={`No action handler registered for action type "${actionType}". Register it in the render context's actionRegistry or convert it to an action pipeline.`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        marginLeft: '4px',
        padding: '1px 6px',
        borderRadius: '4px',
        backgroundColor: '#fffbeb',
        border: '1px solid #f59e0b',
        color: '#b45309',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '11px',
        lineHeight: '16px',
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
      }}
    >
      <AlertTriangle size={12} aria-hidden="true" />
      Unknown action: {actionType}
    </span>
  );
}

/**
 * Returns the action type of a legacy `props.action` binding that no host handler and no
 * built-in handler will execute (or `'invalid'` for a malformed binding); `null` when it
 * resolves.
 */
export function getUnresolvedLegacyActionType(action: unknown, context?: RenderContext): string | null {
  if (!isActionBinding(action)) {
    return 'invalid';
  }
  return isLegacyActionResolvable(context?.actionRegistry, action.type) ? null : action.type;
}

/**
 * Pick the responsive strategy: an explicit `responsive` wins; otherwise published pages
 * (`mode="runtime"` with no `viewport`) use real `@media` rules, while the editor canvas and
 * device-frame previews (which pass `viewport`) keep the per-viewport inline merge.
 */
export function resolveResponsiveMode(
  responsive: ResponsiveMode | undefined,
  mode: 'editor' | 'runtime',
  viewport: 'desktop' | 'tablet' | 'mobile' | undefined,
): ResponsiveMode {
  if (responsive) return responsive;
  return mode === 'runtime' && viewport === undefined ? 'css' : 'viewport';
}

const KubuildRendererComponent: React.FC<KubuildRendererProps> = ({
  document,
  registry = createDefaultComponentRegistry(),
  context: hostContext,
  viewport: viewportProp,
  mode = 'runtime',
  responsive: responsiveProp,
  className,
  showToastContainer = true,
  onNodeClick,
  onDiagnostic,
  onActionDispatch,
  onNodePropChange,
  selectedNodeId,
  effects,
  runEffects,
}) => {
  const rootRef = React.useRef<HTMLDivElement>(null);
  // Every node, form and action reads the mode from the context (STORA-677): in the editor
  // no action pipeline runs, whichever component triggers it.
  const context = React.useMemo<RenderContext | undefined>(
    () => (hostContext?.renderMode === mode ? hostContext : { ...(hostContext ?? {}), renderMode: mode }),
    [hostContext, mode],
  );
  const hasDocument = !!document?.document;
  useDocumentEffects(rootRef, document, effects, hasDocument && (runEffects ?? mode === 'runtime'), mode);

  if (!hasDocument) {
    return <div className={className}>Empty Document</div>;
  }

  const viewport = viewportProp ?? 'desktop';
  const responsive = resolveResponsiveMode(responsiveProp, mode, viewportProp);

  // Breakpoint @media rules for `responsive: 'css'` — pure function of the document, so the
  // server-rendered <style> matches the client's on hydration (STORA-540).
  const responsiveStylesCss = React.useMemo(
    () => (responsive === 'css' ? collectResponsiveStylesCss(document) : ''),
    [document, responsive],
  );
  const stateStylesCss = React.useMemo(
    () => collectStateStylesCss(document),
    [document],
  );
  const animStylesCss = React.useMemo(
    () => collectAnimationStylesCss(document),
    [document],
  );
  // Design tokens (STORA-551) exposed as CSS custom properties on the root, so node styles
  // like `var(--kb-color-primary)` resolve. Host `context.theme` overrides document tokens.
  const themeStyle = React.useMemo(
    () => themeToCssProperties(resolveRuntimeTheme(document, context)),
    [document, context],
  );

  // The document's tracking (or the legacy metadata location) merged with the pixels the host
  // applies (`context.tracking.inheritedPixels`). Keyed by its JSON so a re-parsed but equal
  // config doesn't re-inject on every render.
  const documentTracking = document?.tracking ?? document?.metadata?.tracking;
  const inheritedPixels = context?.tracking?.inheritedPixels;
  const trackingKey = React.useMemo(() => {
    if (!documentTracking && !inheritedPixels?.length) return null;
    return JSON.stringify(resolveTrackingConfig(documentTracking, inheritedPixels));
  }, [documentTracking, inheritedPixels]);

  React.useEffect(() => {
    if (mode === 'runtime' && trackingKey) {
      return injectTrackingScripts(JSON.parse(trackingKey));
    }
  // trackingKey is a stable string — safe to use instead of the object reference
  }, [mode, trackingKey]);

  return (
    <RenderContextProvider value={context}>
      <div ref={rootRef} className={`kubuild-canvas-root ${className || ''}`} style={themeStyle}>
        {/* Compiled breakpoint overrides as scoped @media rules — STORA-540 */}
        {responsiveStylesCss ? (
          <style data-kubuild-responsive-styles dangerouslySetInnerHTML={styleElementHtml(responsiveStylesCss)} />
        ) : null}
        {/* Compiled pseudo-state CSS (:hover/:active/:focus) — STORA-222 */}
        {stateStylesCss ? <style data-kubuild-state-styles dangerouslySetInnerHTML={styleElementHtml(stateStylesCss)} /> : null}
        {/* Compiled animation & hover micro-interactions CSS — STORA-264 */}
        {animStylesCss ? <style data-kubuild-animation-styles dangerouslySetInnerHTML={styleElementHtml(animStylesCss)} /> : null}
        <NodeRenderer
          node={document.document}
          document={document}
          registry={registry}
          context={context}
          viewport={viewport}
          mode={mode}
          responsive={responsive}
          onNodeClick={onNodeClick}
          onDiagnostic={onDiagnostic}
          onActionDispatch={onActionDispatch}
          onNodePropChange={onNodePropChange}
          selectedNodeId={selectedNodeId}
        />
        {showToastContainer && <ToastContainer />}
      </div>
    </RenderContextProvider>
  );
};

export const KubuildRenderer = React.memo(KubuildRendererComponent);
