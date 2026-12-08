import React, { useEffect } from 'react';
import type { ComponentFieldDefinition } from '@kubuild/components';
import type { Diagnostic } from '@kubuild/core';
import type { Node, PageDocument } from '@kubuild/schema';
import type { EditorLocale } from '../../i18n/index.js';

/** Outcome of `CustomFieldControlProps.onChange`, mirroring the inspector's own prop commits. */
export interface CustomFieldChangeResult {
  success: boolean;
  /** Why the value was rejected (e.g. the definition's `validateProps` failed). */
  error?: string;
}

/**
 * Props the inspector passes to a host-provided control for a `type: 'custom'` prop field
 * (STORA-668).
 */
export interface CustomFieldControlProps {
  /** Current prop value (`node.props[field.name]`); `undefined` when unset. */
  value: unknown;
  /**
   * Commits a new value through `UPDATE_PROPS`, so it is undoable and validated by the
   * definition's `validateProps`. The value must be JSON-serializable: it is stored in the
   * document as-is.
   */
  onChange: (value: unknown) => CustomFieldChangeResult;
  /** The field definition, including its `control` id, `label` and `description`. */
  field: ComponentFieldDefinition;
  /** The selected node that owns the prop. */
  node: Node;
  /** The document being edited. */
  document: PageDocument;
  /** Active editor locale, for the control's own strings. */
  locale: EditorLocale;
}

/**
 * Host controls keyed by the `control` id that `type: 'custom'` fields name, e.g.
 * `{ productPicker: ProductPicker }`. They live in the editor only: nothing about them is
 * written to the document, the component definition or the renderer.
 */
export type CustomFieldControls = Readonly<Record<string, React.ComponentType<CustomFieldControlProps>>>;

/** Provided by `KubuildEditor` from its `customFieldControls` prop. */
export const CustomFieldControlsContext = React.createContext<CustomFieldControls | undefined>(undefined);

export function useCustomFieldControls(): CustomFieldControls | undefined {
  return React.useContext(CustomFieldControlsContext);
}

/** Read-only view of the prop value, shown when the host control is missing or crashed. */
const ReadOnlyJsonValue: React.FC<{ value: unknown; notice: string }> = ({ value, notice }) => (
  <div data-testid="custom-field-fallback">
    <pre className="w-full max-h-40 overflow-auto text-xs font-mono bg-slate-50 text-slate-700 border border-slate-200 rounded px-2 py-1.5 whitespace-pre-wrap break-all m-0">
      {JSON.stringify(value ?? null, null, 2)}
    </pre>
    <p className="mt-1 text-[11px] text-amber-700">{notice}</p>
  </div>
);

interface ControlErrorBoundaryProps {
  value: unknown;
  notice: string;
  onError: (error: Error) => void;
  children: React.ReactNode;
}

interface ControlErrorBoundaryState {
  hasError: boolean;
}

/**
 * Keeps a throwing host control from taking down the inspector. The parent keys it by
 * node + field + control, so selecting another node gives the control a fresh try.
 */
class ControlErrorBoundary extends React.Component<ControlErrorBoundaryProps, ControlErrorBoundaryState> {
  state: ControlErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ControlErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    this.props.onError(error);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return <ReadOnlyJsonValue value={this.props.value} notice={this.props.notice} />;
    }
    return this.props.children;
  }
}

export interface CustomPropControlProps {
  field: ComponentFieldDefinition;
  node: Node;
  document: PageDocument;
  locale: EditorLocale;
  controls: CustomFieldControls | undefined;
  onCommit: (value: unknown) => CustomFieldChangeResult;
  onDiagnostic?: (diagnostic: Diagnostic) => void;
  /** Shown under the read-only value when the control id is not registered. */
  unknownControlNotice: string;
  /** Shown under the read-only value when the control threw. */
  controlErrorNotice: string;
}

/** Inspector slot for a `type: 'custom'` prop field: the host control, or a read-only fallback. */
export const CustomPropControl: React.FC<CustomPropControlProps> = ({
  field,
  node,
  document,
  locale,
  controls,
  onCommit,
  onDiagnostic,
  unknownControlNotice,
  controlErrorNotice,
}) => {
  const controlId = field.control;
  const Control = controlId !== undefined && Object.hasOwn(controls ?? {}, controlId) ? controls?.[controlId] : undefined;
  const value = node.props?.[field.name];
  const isMissing = Control === undefined;

  useEffect(() => {
    if (!isMissing) return;
    onDiagnostic?.({
      code: 'UNKNOWN_FIELD_CONTROL',
      nodeId: node.id,
      componentType: node.type,
      propName: field.name,
      control: controlId,
      message:
        controlId === undefined
          ? `Prop field "${field.name}" of "${node.type}" has type 'custom' but no control id.`
          : `No custom field control "${controlId}" is registered for prop "${field.name}" of "${node.type}". Pass it in KubuildEditor's customFieldControls.`,
    });
    // Reported once per node + field + control, not on every value change.
  }, [isMissing, node.id, node.type, field.name, controlId]);

  if (isMissing) {
    return <ReadOnlyJsonValue value={value} notice={unknownControlNotice} />;
  }

  return (
    <ControlErrorBoundary
      key={`${node.id}:${field.name}:${controlId}`}
      value={value}
      notice={controlErrorNotice}
      onError={(error) =>
        onDiagnostic?.({
          code: 'FIELD_CONTROL_ERROR',
          nodeId: node.id,
          componentType: node.type,
          propName: field.name,
          control: controlId,
          message: `Custom field control "${controlId}" failed: ${error.message}`,
        })
      }
    >
      <Control value={value} onChange={onCommit} field={field} node={node} document={document} locale={locale} />
    </ControlErrorBoundary>
  );
};
