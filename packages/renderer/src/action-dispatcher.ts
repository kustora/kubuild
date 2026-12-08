import React, { useEffect } from 'react';
import type { PageDocument, Node, ActionTriggerType, ActionPipeline } from '@kubuild/schema';
import { ActionPipelineExecutor, type Diagnostic } from '@kubuild/core';
import type { RenderContext } from './render-context.js';
import type { FormRuntimeContextValue } from './form-context.js';
import { registerDefaultActionRunners } from './action-runners/index.js';

/**
 * Options for executing node action pipelines.
 */
export interface ExecuteNodeActionsOptions {
  node: Node;
  trigger: ActionTriggerType | string;
  document?: PageDocument;
  context?: RenderContext;
  formContext?: FormRuntimeContextValue | null;
  extraContext?: Record<string, unknown>;
  onDiagnostic?: (diagnostic: Diagnostic) => void;
  onActionDispatch?: (
    actionType: string,
    payload: Record<string, unknown> | undefined,
    nodeId: string,
  ) => void;
  executor?: ActionPipelineExecutor;
  /**
   * Render mode of the caller. Falls back to `context.renderMode`. In `'editor'` matching
   * pipelines are not run (STORA-677).
   */
  mode?: 'editor' | 'runtime';
}

/**
 * Execution outcome from executeNodeActions.
 */
export interface NodeActionExecutionOutcome {
  executed: boolean;
  success: boolean;
  error?: unknown;
  /** Set when matching pipelines exist but were not run because this is the editor. */
  skipped?: 'editor';
}

/**
 * Executes all action pipelines defined on a node that match a specific trigger.
 */
export async function executeNodeActions(
  options: ExecuteNodeActionsOptions,
): Promise<NodeActionExecutionOutcome> {
  const {
    node,
    trigger,
    document,
    context,
    formContext,
    extraContext,
    onDiagnostic,
    onActionDispatch,
    executor: customExecutor,
  } = options;

  if (!node.actions || !Array.isArray(node.actions) || node.actions.length === 0) {
    return { executed: false, success: true };
  }

  const matchingPipelines = node.actions.filter(
    (p: ActionPipeline) => p.trigger === trigger && p.enabled !== false,
  );

  if (matchingPipelines.length === 0) {
    return { executed: false, success: true };
  }

  // The editor canvas never runs page behavior: a click there selects the element. Preview
  // renders in 'runtime', where everything runs.
  if ((options.mode ?? context?.renderMode) === 'editor') {
    return { executed: false, success: true, skipped: 'editor' };
  }

  const executor = customExecutor || new ActionPipelineExecutor();
  registerDefaultActionRunners(executor);

  // Build merged execution context
  const executionContext: Record<string, unknown> = {
    trigger,
    form: formContext ? { ...formContext.values } : {},
    variables: context?.variables ? { ...context.variables } : {},
    nodeId: node.id,
    document,
    toastManager: (context as unknown as Record<string, unknown> | undefined)?.['toastManager'],
    modalManager: (context as unknown as Record<string, unknown> | undefined)?.['modalManager'],
    trackingConfig: (context as unknown as Record<string, unknown> | undefined)?.['trackingConfig'] ||
      (document as unknown as { tracking?: unknown })?.tracking ||
      (document as unknown as { metadata?: { tracking?: unknown } })?.metadata?.tracking,
    // Host-provided tracking runtime (relay URL etc.) — never read from the document.
    trackingRuntime: context?.tracking,
    reportDiagnostic: (diagnostic: Diagnostic) => {
      onDiagnostic?.(diagnostic);
      context?.onDiagnostic?.(diagnostic);
    },
    ...(extraContext || {}),
  };

  for (const pipeline of matchingPipelines) {
    const result = await executor.execute(pipeline, {
      context: executionContext,
    });

    if (onActionDispatch && pipeline.steps.length > 0) {
      onActionDispatch(pipeline.steps[0].type, pipeline.steps[0].payload, node.id);
    }

    if (!result.success) {
      const errorMsg =
        result.error instanceof Error
          ? result.error.message
          : String(result.error || `Action pipeline "${pipeline.id}" failed`);

      const diagnostic: Diagnostic = {
        code: 'ACTION_EXECUTION_ERROR',
        actionType: pipeline.steps[0]?.type || trigger,
        nodeId: node.id,
        message: errorMsg,
        error: result.error,
      };

      onDiagnostic?.(diagnostic);
      context?.onDiagnostic?.(diagnostic);

      return {
        executed: true,
        success: false,
        error: result.error,
      };
    }
  }

  return {
    executed: true,
    success: true,
  };
}

/**
 * Hook to execute `load` lifecycle action pipelines on component mount.
 */
export function useNodeLoadActions(
  node: Node,
  options: {
    document?: PageDocument;
    context?: RenderContext;
    formContext?: FormRuntimeContextValue | null;
    onDiagnostic?: (diagnostic: Diagnostic) => void;
    onActionDispatch?: (
      actionType: string,
      payload: Record<string, unknown> | undefined,
      nodeId: string,
    ) => void;
    mode?: 'editor' | 'runtime';
  },
): void {
  const hasLoadActions = node.actions?.some(
    (p) => p.trigger === 'load' && p.enabled !== false,
  );

  if (!hasLoadActions) {
    return;
  }

  // Check if currently inside a React component render execution
  const reactInternals =
    (React as any)?.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE ||
    (React as any)?.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  const currentDispatcher =
    reactInternals?.H || reactInternals?.ReactCurrentDispatcher?.current;
  if (!currentDispatcher) {
    return;
  }

  try {
    useEffect(() => {
      if (options.mode === 'editor') return;
      executeNodeActions({
        node,
        trigger: 'load',
        document: options.document,
        context: options.context,
        formContext: options.formContext,
        onDiagnostic: options.onDiagnostic,
        onActionDispatch: options.onActionDispatch,
      });
    }, [
      node,
      options.document,
      options.context,
      options.formContext,
      options.onDiagnostic,
      options.onActionDispatch,
      options.mode,
    ]);
  } catch {
    // Gracefully handle when called outside React render cycle
  }
}
