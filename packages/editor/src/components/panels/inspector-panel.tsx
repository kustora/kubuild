import React, { useEffect, useState, useRef } from 'react';
import { ComponentRegistry, ComponentFieldDefinition, isBindableField } from '@kubuild/components';
import { findNodeById, findNodeLocation, resolveTrackingConfig } from '@kubuild/core';
import { isVariableBinding, PageDocument, AnimationConfig, ActionPipeline } from '@kubuild/schema';
import type { PixelCredentialOption, TrackingPixelInput } from '@kubuild/schema';
import { useEditorStore, Viewport } from '../../store/index.js';
import { VariableBindingControl, toBindingValue } from '../ui/variable-picker.js';
import { AssetManagerModal } from '../modals/asset-manager-modal.js';
import { ActionBuilderModal } from '../action-builder/action-builder-modal.js';
import { TrackingSettingsModal, type SaveTrackingSecretHandler } from '../modals/tracking-settings-modal.js';
import { TableSpreadsheetEditor } from '../table-editor/table-spreadsheet-editor.js';
import { BoxModelEditor } from '../style-manager/box-model-editor.js';
import { StyleManagerAccordion } from '../style-manager/style-manager-accordion.js';
import { TraitsPanel } from './traits-panel.js';
import { ActionPropControl } from './action-prop-control.js';
import { ComponentIcon } from '../ui/icons.js';
import { replayNodeAnimation } from '@kubuild/renderer';
import { AlertTriangle, Palette, Settings, Crosshair, Trash2, X, Zap, Sparkles, Radio, Upload, Image as ImageIcon, Link2 } from 'lucide-react';

import { StyleSectorId } from '../style-manager/style-manager-accordion.js';
import { EditorInspectorConfig, EditorMode, ResolvedAiEditorConfig, isAnyAiFeatureEnabled } from '../../config/index.js';
import { useTranslation } from '../../i18n/index.js';
import type { MediaTranslations } from '../../i18n/index.js';
import { LanguageSwitcher } from '../ui/language-switcher.js';
import type { AssetProvider, Diagnostic } from '@kubuild/core';
import { AiChatPanel } from '../ai-chat/ai-chat-panel.js';
import { EffectsSector } from './effects-panel.js';
import { CustomPropControl, useCustomFieldControls, type CustomFieldControls } from './custom-field-control.js';
import { useEffectRegistry } from '../layout/effect-registry-context.js';


export interface InspectorPanelProps {
  registry: ComponentRegistry;
  className?: string;
  document?: PageDocument;
  selectedNodeId?: string | null;
  config?: EditorInspectorConfig;
  /** Active editor mode ('simple' | 'advance'). Falls back to store editorMode. */
  mode?: EditorMode;
  /** Callback when the user switches mode from inside the inspector (e.g. "Switch to Advance Mode"). */
  onModeChange?: (mode: EditorMode) => void;
  /**
   * Fully-resolved AI config. Gates the AI tab, which hosts the AI Chat Panel — omitted
   * (or every feature off) means the tab does not render at all, matching every other AI
   * feature's opt-in-only behavior.
   */
  aiConfig?: ResolvedAiEditorConfig;
  /** Forwarded to the AI Chat Panel in the AI tab (see `KubuildEditorProps.onDiagnostic`). */
  onDiagnostic?: (diagnostic: Diagnostic) => void;
  /** Saved pixel credentials for the account/workspace (fetched by the host app). */
  trackingCredentials?: PixelCredentialOption[];
  /** Opens the host app's credential management page (e.g. /dashboard/marketing). */
  onManageCredentials?: () => void;
  /** Stores a tracking secret on the host; returns the credentialId kept in the document. */
  onSaveTrackingSecret?: SaveTrackingSecretHandler;
  /** Host tracking relay URL, shown read-only in the tracking modal. */
  trackingRelayUrl?: string;
  /** Pixels the host applies to this document (`context.tracking.inheritedPixels`). */
  inheritedTrackingPixels?: readonly TrackingPixelInput[];
  /** Label for those pixels in the tracking modal, e.g. "this funnel". */
  inheritedTrackingPixelsLabel?: string;
  /** Host asset provider for direct uploads and asset management */
  assetProvider?: AssetProvider;
  /**
   * Host controls for `type: 'custom'` prop fields (STORA-668), keyed by the field's
   * `control` id. Falls back to `KubuildEditor`'s `customFieldControls` (via context).
   */
  customFieldControls?: CustomFieldControls;
}

const SPACING_FIELDS: Array<{ name: string; label: string }> = [
  { name: 'marginTop', label: 'Margin Top' },
  { name: 'marginRight', label: 'Margin Right' },
  { name: 'marginBottom', label: 'Margin Bottom' },
  { name: 'marginLeft', label: 'Margin Left' },
  { name: 'paddingTop', label: 'Padding Top' },
  { name: 'paddingRight', label: 'Padding Right' },
  { name: 'paddingBottom', label: 'Padding Bottom' },
  { name: 'paddingLeft', label: 'Padding Left' },
];

const SPACING_UNITS = ['px', 'rem', '%', 'em', 'vh', 'vw', 'auto'] as const;
type SpacingUnit = (typeof SPACING_UNITS)[number];

function parseSpacingValue(val: unknown): { num: string; unit: SpacingUnit } {
  if (typeof val === 'number') {
    return { num: String(val), unit: 'px' };
  }
  if (typeof val !== 'string' || val.trim() === '') {
    return { num: '', unit: 'px' };
  }
  const str = val.trim();
  if (str.toLowerCase() === 'auto') {
    return { num: 'auto', unit: 'auto' };
  }
  const match = str.match(/^(-?\d*\.?\d+)\s*(px|rem|%|em|vh|vw)?$/i);
  if (match) {
    const unitMatch = (match[2]?.toLowerCase() || 'px') as SpacingUnit;
    return {
      num: match[1],
      unit: (SPACING_UNITS as readonly string[]).includes(unitMatch) ? unitMatch : 'px',
    };
  }
  return { num: str, unit: 'px' };
}

// Desktop edits target the 'base' style layer (every ComponentDefinition ships its
// baseline appearance under 'base'; nothing populates a distinct 'desktop' key today).
function styleBreakpointFor(viewport: Viewport): 'base' | 'tablet' | 'mobile' {
  return viewport === 'desktop' ? 'base' : viewport;
}

function ErrorText({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <div role="alert" className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 mt-1">
      {message}
    </div>
  );
}

interface StringPropControlProps {
  nodeId: string;
  field: ComponentFieldDefinition;
  value: unknown;
  onCommit: (field: ComponentFieldDefinition, value: unknown, isBlur: boolean) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * `<input type="datetime-local">` for `datetime` fields. Stores the wall-clock value as
 * "YYYY-MM-DDTHH:mm[:ss]" (no offset); the timezone is a separate prop where it matters.
 */
const DATETIME_LOCAL_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?)/;

const DateTimePropControl: React.FC<{
  field: ComponentFieldDefinition;
  value: unknown;
  onCommit: (field: ComponentFieldDefinition, value: unknown, isBlur: boolean) => void;
}> = ({ field, value, onCommit }) => {
  // Anything the native input can't display (an offset/`Z` suffix, a bad string) is shown
  // as the wall-clock prefix when there is one, otherwise empty.
  const match = typeof value === 'string' ? DATETIME_LOCAL_RE.exec(value.trim()) : null;
  return (
    <input
      type="datetime-local"
      step={1}
      value={match ? match[1] : ''}
      onChange={(e) => onCommit(field, e.target.value, true)}
      className="w-full text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
    />
  );
};

const StringPropControl: React.FC<StringPropControlProps> = ({
  nodeId,
  field,
  value,
  onCommit,
  onKeyDown,
}) => {
  const valueStr = typeof value === 'string' ? value : '';
  const [text, setText] = useState(valueStr);
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setText(typeof value === 'string' ? value : '');
    }
  }, [value, nodeId, field.name]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    setText(nextVal);
    onCommit(field, nextVal, false);
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    onCommit(field, text, true);
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    onCommit(field, text, false);
  };

  return (
    <input
      type="text"
      value={text}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={onKeyDown}
      placeholder={field.defaultValue !== undefined ? String(field.defaultValue) : ''}
      className="w-full text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
    />
  );
};

function getAssetDisplayName(urlOrData: string, media: MediaTranslations): string {
  if (!urlOrData) return '';
  if (urlOrData.startsWith('data:image/')) return media.embeddedImage;
  if (urlOrData.startsWith('blob:')) return media.blobFile;
  try {
    const parsed = new URL(urlOrData);
    const pathname = parsed.pathname;
    const segments = pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last) {
      const decoded = decodeURIComponent(last);
      const cleanName = decoded.replace(/^(\d{10,14}|[a-f0-9-]{36})[-_]/, '');
      return cleanName || decoded;
    }
  } catch {
    const segments = urlOrData.split('/').filter(Boolean);
    return segments[segments.length - 1] || urlOrData;
  }
  return media.imageAsset;
}

interface MediaSrcPropControlProps {
  nodeId: string;
  field: ComponentFieldDefinition;
  value: unknown;
  onCommit: (field: ComponentFieldDefinition, value: unknown, isBlur: boolean) => void;
  onOpenAssetPicker: () => void;
  assetProvider?: AssetProvider;
}

const MediaSrcPropControl: React.FC<MediaSrcPropControlProps> = ({
  nodeId,
  field,
  value,
  onCommit,
  onOpenAssetPicker,
  assetProvider,
}) => {
  const valueStr = typeof value === 'string' ? value : '';
  const [text, setText] = useState(valueStr);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isFocusedRef = useRef(false);
  const { media } = useTranslation().t;

  useEffect(() => {
    if (!isFocusedRef.current) {
      setText(typeof value === 'string' ? value : '');
    }
  }, [value, nodeId, field.name]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = e.target.value;
    setText(nextVal);
    onCommit(field, nextVal, false);
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    onCommit(field, text, true);
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    onCommit(field, text, false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (assetProvider?.upload) {
      setIsUploading(true);
      setUploadError(null);
      try {
        const info = await assetProvider.upload(file);
        setText(info.url);
        onCommit(field, info.url, true);
        setShowUrlInput(false);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : media.uploadFailed;
        setUploadError(msg);
      } finally {
        setIsUploading(false);
      }
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        setText(dataUrl);
        onCommit(field, dataUrl, true);
        setShowUrlInput(false);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleClear = () => {
    setText('');
    onCommit(field, '', true);
    setShowUrlInput(false);
  };

  const isDataUrl = text.startsWith('data:image/');
  const hasPreview = text.trim().length > 0 && (isDataUrl || text.startsWith('http://') || text.startsWith('https://') || text.startsWith('blob:'));
  const isLocalFilePath = text.trim().startsWith('file:') || /^[a-zA-Z]:\\/.test(text.trim());
  const displayName = getAssetDisplayName(text, media);

  return (
    <div className="flex flex-col gap-1.5">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept="image/png, image/jpeg, image/jpg, image/webp, image/svg+xml, image/gif, image/avif"
        className="hidden"
        disabled={isUploading}
      />

      {hasPreview ? (
        <div className="flex flex-col gap-1.5">
          {/* Preview Card without showing ugly raw URL */}
          <div className="flex flex-col gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
            {/* Top row: Thumbnail + Details + Remove button */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded border border-slate-300 bg-white overflow-hidden shrink-0 flex items-center justify-center shadow-2xs">
                <img
                  src={text}
                  alt={media.previewAlt}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <span className="text-xs font-semibold text-slate-800 truncate" title={displayName}>
                  {displayName}
                </span>
                <span className="text-[10px] text-slate-400 truncate">
                  {isDataUrl ? media.localImage : media.imageAsset}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClear}
                title={media.removeImage}
                aria-label={media.removeImage}
                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded border border-slate-200 bg-white transition cursor-pointer shadow-2xs shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Bottom action row: Replace / Gallery */}
            <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-200/60">
              <button
                type="button"
                title={isUploading ? media.uploadingImage : media.replaceImageTitle}
                aria-label={media.replaceImageAria}
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 py-1.5 px-2 text-xs rounded border border-slate-300 bg-white text-slate-700 hover:text-blue-600 hover:border-blue-400 hover:bg-blue-50/50 transition flex items-center justify-center gap-1.5 font-medium cursor-pointer shadow-2xs disabled:opacity-50"
              >
                {isUploading ? (
                  <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span className="text-[11px]">{isUploading ? media.uploading : media.replace}</span>
              </button>
              <button
                type="button"
                title={media.browseGallery}
                aria-label={media.browseGallery}
                disabled={isUploading}
                onClick={onOpenAssetPicker}
                className="py-1.5 px-2.5 rounded border border-slate-300 bg-white text-slate-600 hover:text-blue-600 hover:border-blue-400 hover:bg-blue-50/50 transition flex items-center justify-center gap-1 text-xs font-medium cursor-pointer shadow-2xs disabled:opacity-50"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span className="text-[11px]">{media.gallery}</span>
              </button>
            </div>
          </div>

          {/* Optional toggle for manual URL if needed */}
          {showUrlInput ? (
            <div className="flex items-center gap-1.5 mt-0.5">
              <input
                type="text"
                value={text}
                disabled={isUploading}
                onFocus={handleFocus}
                onChange={handleChange}
                onBlur={handleBlur}
                placeholder="https://..."
                className="flex-1 min-w-0 text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => setShowUrlInput(false)}
                className="p-1 text-slate-400 hover:text-slate-600 text-xs"
                title={media.hideUrl}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowUrlInput(true)}
              className="text-[10px] text-slate-400 hover:text-slate-600 self-start flex items-center gap-1 hover:underline cursor-pointer"
            >
              <Link2 className="w-3 h-3" />
              <span>{media.useManualUrl}</span>
            </button>
          )}
        </div>
      ) : (
        /* When NO image is selected yet */
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title={isUploading ? media.uploadingImage : media.uploadFromDevice}
              aria-label={media.uploadFromDevice}
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 py-2 px-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 hover:bg-blue-50/30 hover:border-blue-400 text-slate-600 hover:text-blue-600 transition flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              {isUploading ? (
                <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{isUploading ? media.uploading : media.uploadImage}</span>
            </button>
            <button
              type="button"
              title={media.browseGallery}
              aria-label={media.browseGallery}
              disabled={isUploading}
              onClick={onOpenAssetPicker}
              className="py-2 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:text-blue-600 hover:border-blue-400 hover:bg-blue-50/50 transition flex items-center gap-1 text-xs font-medium cursor-pointer shadow-2xs"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span className="text-[11px]">{media.gallery}</span>
            </button>
          </div>

          {showUrlInput ? (
            <div className="flex items-center gap-1.5 mt-0.5">
              <input
                type="text"
                value={text}
                disabled={isUploading}
                onFocus={handleFocus}
                onChange={handleChange}
                onBlur={handleBlur}
                placeholder="https://..."
                className="flex-1 min-w-0 text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={() => setShowUrlInput(false)}
                className="p-1 text-slate-400 hover:text-slate-600 text-xs"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowUrlInput(true)}
              className="text-[10px] text-slate-400 hover:text-slate-600 self-start flex items-center gap-1 hover:underline cursor-pointer"
            >
              <Link2 className="w-3 h-3" />
              <span>{media.useManualUrl}</span>
            </button>
          )}
        </div>
      )}

      {uploadError && (
        <span className="text-[10px] text-red-500 font-medium">{uploadError}</span>
      )}

      {isLocalFilePath && (
        <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-1.5 leading-tight">
          {media.localPathWarning(media.replace)}
        </div>
      )}
    </div>
  );
};


interface TextAreaPropControlProps {
  nodeId: string;
  field: ComponentFieldDefinition;
  value: unknown;
  onCommit: (field: ComponentFieldDefinition, value: unknown, isBlur: boolean) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}

const TextAreaPropControl: React.FC<TextAreaPropControlProps> = ({
  nodeId,
  field,
  value,
  onCommit,
  onKeyDown,
}) => {
  const valueStr = typeof value === 'string' ? value : '';
  const [text, setText] = useState(valueStr);
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setText(typeof value === 'string' ? value : '');
    }
  }, [value, nodeId, field.name]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    setText(nextVal);
    onCommit(field, nextVal, false);
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    onCommit(field, text, true);
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    onCommit(field, text, false);
  };

  return (
    <textarea
      value={text}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={onKeyDown}
      rows={3}
      placeholder={field.defaultValue !== undefined ? String(field.defaultValue) : ''}
      className="w-full text-xs font-mono bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
    />
  );
};

interface NumberPropControlProps {
  nodeId: string;
  field: ComponentFieldDefinition;
  value: unknown;
  onCommit: (field: ComponentFieldDefinition, value: unknown, isBlur: boolean) => void;
  setError: (error: string | null) => void;
}

const NumberPropControl: React.FC<NumberPropControlProps> = ({
  nodeId,
  field,
  value,
  onCommit,
  setError,
}) => {
  const valueStr = typeof value === 'number' ? String(value) : '';
  const [text, setText] = useState(valueStr);
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setText(typeof value === 'number' ? String(value) : '');
    }
  }, [value, nodeId, field.name]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setText(val);
    if (val === '' || val === '-') {
      setError(null);
      return;
    }
    const parsed = Number(val);
    if (Number.isNaN(parsed)) {
      setError('Must be a number.');
      return;
    }
    setError(null);
    onCommit(field, parsed, false);
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    if (text === '') {
      onCommit(field, undefined, true);
      return;
    }
    const parsed = Number(text);
    if (Number.isNaN(parsed)) {
      setError('Must be a number.');
      return;
    }
    onCommit(field, parsed, true);
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    setError(null);
  };

  return (
    <input
      type="number"
      value={text}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder={field.defaultValue !== undefined ? String(field.defaultValue) : ''}
      className="w-full text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
    />
  );
};

interface SpacingControlProps {
  nodeId: string;
  breakpoint: 'base' | 'tablet' | 'mobile';
  fieldName: string;
  fieldLabel: string;
  value: unknown;
  onCommit: (fieldName: string, value: string) => void;
  error?: string | null;
}

const SpacingControl: React.FC<SpacingControlProps> = ({
  nodeId,
  breakpoint,
  fieldName,
  fieldLabel,
  value,
  onCommit,
  error,
}) => {
  const parsed = parseSpacingValue(value);
  const [num, setNum] = useState(parsed.num);
  const [unit, setUnit] = useState<SpacingUnit>(parsed.unit);

  useEffect(() => {
    const next = parseSpacingValue(value);
    setNum(next.num);
    setUnit(next.unit);
  }, [value, nodeId, breakpoint]);

  const handleNumChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawNum = e.target.value;
    setNum(rawNum);
    if (rawNum.trim() === '') {
      onCommit(fieldName, '');
      return;
    }
    if (unit === 'auto') {
      onCommit(fieldName, 'auto');
      return;
    }
    onCommit(fieldName, `${rawNum.trim()}${unit}`);
  };

  const handleUnitChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextUnit = e.target.value as SpacingUnit;
    setUnit(nextUnit);
    if (nextUnit === 'auto') {
      setNum('auto');
      onCommit(fieldName, 'auto');
      return;
    }
    if (num === 'auto') {
      setNum('');
      onCommit(fieldName, '');
      return;
    }
    if (num.trim() !== '') {
      onCommit(fieldName, `${num.trim()}${nextUnit}`);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      (e.target as HTMLInputElement).blur();
    }
  };

  const isMargin = fieldName.startsWith('margin');

  return (
    <div>
      <label className="block text-xs font-medium text-slate-600 mb-1">{fieldLabel}</label>
      <div className="flex items-center rounded border border-slate-300 bg-white focus-within:ring-1 focus-within:ring-blue-500 focus-within:border-blue-500 overflow-hidden shadow-xs">
        <input
          type={unit === 'auto' ? 'text' : 'number'}
          value={num}
          placeholder="0"
          disabled={unit === 'auto'}
          onChange={handleNumChange}
          onKeyDown={handleKeyDown}
          className="w-full min-w-0 text-xs bg-white text-slate-900 px-2 py-1.5 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
        />
        <select
          value={unit}
          onChange={handleUnitChange}
          aria-label={`${fieldLabel} Unit`}
          className="shrink-0 text-xs bg-slate-100 text-slate-700 font-medium px-1.5 py-1.5 border-l border-slate-200 focus:outline-none cursor-pointer hover:bg-slate-200 transition"
        >
          <option value="px">px</option>
          <option value="rem">rem</option>
          <option value="%">%</option>
          <option value="em">em</option>
          <option value="vh">vh</option>
          <option value="vw">vw</option>
          {isMargin && <option value="auto">auto</option>}
        </select>
      </div>
      <ErrorText message={error} />
    </div>
  );
};

/**
 * Amber warning badge shown above the style manager while editing a
 * non-default pseudo-state layer (e.g. `:hover`) — STORA-223.
 */
export const StateEditingBadge: React.FC<{ state: string }> = ({ state }) => {
  const { t } = useTranslation();
  const friendly =
    state === ':hover'
      ? t.hover
      : state === ':active'
      ? t.pressed
      : state === ':focus'
      ? t.focused
      : state;

  return (
    <div
      data-testid="state-editing-badge"
      className="flex items-center gap-1.5 mb-2 px-2 py-1.5 rounded bg-amber-50 border border-amber-300 text-amber-800 text-xs font-medium"
    >
      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
      <span>{t.editingStateBadge(friendly, state)}</span>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// NodePixelEventSection — inline pixel event config per element
// Reads/writes a specially-labelled ActionPipeline (label = '_kubuild_pixel')
// so the existing handleClick → executeNodeActions in renderer fires it.
// ─────────────────────────────────────────────────────────────────────────────

const PIXEL_PIPELINE_LABEL = '_kubuild_pixel';

const META_STANDARD_EVENTS_LIST = [
  'PageView','Purchase','Lead','AddToCart','InitiateCheckout',
  'ViewContent','Search','AddPaymentInfo','CompleteRegistration',
  'Contact','Donate','FindLocation','Schedule','Subscribe',
];

interface NodePixelEventSectionProps {
  nodeId: string;
  actions?: ActionPipeline[];
  onUpdateActions: (actions: ActionPipeline[]) => void;
}

const NodePixelEventSection: React.FC<NodePixelEventSectionProps> = ({ nodeId, actions = [], onUpdateActions }) => {
  const { pixelEvent: tx } = useTranslation().t;
  const existing = actions.find((p) => p.label === PIXEL_PIPELINE_LABEL);
  const existingPayload = existing?.steps?.[0]?.type === 'track_event'
    ? (existing.steps[0].payload as { eventName?: string; eventType?: string; provider?: string })
    : undefined;

  const [eventName, setEventName] = useState(existingPayload?.eventName ?? '');
  const [eventType, setEventType] = useState<'standard' | 'custom'>(
    existingPayload?.eventType === 'custom' ? 'custom' : 'standard',
  );
  const [provider, setProvider] = useState(existingPayload?.provider ?? 'all');
  const [isExpanded, setIsExpanded] = useState(!!existing);

  useEffect(() => {
    const p = actions.find((a) => a.label === PIXEL_PIPELINE_LABEL);
    const pay = p?.steps?.[0]?.type === 'track_event'
      ? (p.steps[0].payload as { eventName?: string; eventType?: string; provider?: string })
      : undefined;
    setEventName(pay?.eventName ?? '');
    setEventType(pay?.eventType === 'custom' ? 'custom' : 'standard');
    setProvider(pay?.provider ?? 'all');
    setIsExpanded(!!p);
  }, [nodeId]);

  const handleSave = () => {
    if (!eventName.trim()) return;
    const pixelPipeline: ActionPipeline = {
      id: existing?.id ?? `pixel-${nodeId}`,
      label: PIXEL_PIPELINE_LABEL,
      trigger: 'click',
      enabled: true,
      steps: [{
        id: `pixel-step-${nodeId}`,
        type: 'track_event',
        payload: { eventName: eventName.trim(), eventType, provider, delivery: 'client_only', enabled: true, params: {}, userData: {} },
      }],
    };
    onUpdateActions([...actions.filter((p) => p.label !== PIXEL_PIPELINE_LABEL), pixelPipeline]);
  };

  const handleRemove = () => {
    onUpdateActions(actions.filter((p) => p.label !== PIXEL_PIPELINE_LABEL));
    setEventName(''); setEventType('standard'); setProvider('all'); setIsExpanded(false);
  };

  const isConfigured = !!existing && !!existingPayload?.eventName;

  return (
    <div className="pb-3 border-b border-slate-200 shrink-0">
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden shadow-2xs transition-colors">
        <div className="relative w-full flex items-center bg-slate-50/70 hover:bg-slate-100/70 transition select-none">
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            aria-expanded={isExpanded}
            className="w-full flex items-center justify-between px-3 py-2 text-left cursor-pointer select-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-slate-500 shrink-0">
                <Radio className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-semibold text-slate-700 truncate">{tx.title}</span>
              {isConfigured && (
                <span
                  title={`Event: ${existingPayload!.eventName}`}
                  className="px-1.5 py-0.2 text-[9px] font-bold bg-purple-100 text-purple-700 rounded-full border border-purple-200 leading-none truncate max-w-[120px]"
                >
                  {existingPayload!.eventName}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 ml-2">
              {isConfigured && <span className="w-[19px] h-[19px]" aria-hidden="true" />}
              <span
                className={`text-slate-400 transform transition-transform duration-200 ${
                  isExpanded ? 'rotate-180' : 'rotate-0'
                }`}
              >
                <ComponentIcon iconOrType="chevron-down" size={13} />
              </span>
            </div>
          </button>

          {isConfigured && (
            <div className="absolute right-[29px] top-1/2 -translate-y-1/2 flex items-center">
              <button
                type="button"
                title={tx.removeTitle}
                aria-label={tx.removeTitle}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemove();
                }}
                className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition cursor-pointer"
              >
                <ComponentIcon iconOrType="reset" size={11} />
              </button>
            </div>
          )}
        </div>

        {isExpanded && (
          <div className="p-3 border-t border-slate-100 bg-white flex flex-col gap-3 animate-fadeIn">
            {/* Type toggle */}
            <div className="flex flex-col gap-1">
              <label className="block text-[11px] font-medium text-slate-600">{tx.eventType}</label>
              <div className="flex rounded border border-slate-300 bg-slate-100 p-0.5 shadow-2xs">
                {(['standard', 'custom'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => { setEventType(t); setEventName(''); }}
                    className={`flex-1 py-1 px-2 text-xs font-medium rounded transition flex items-center justify-center cursor-pointer ${
                      eventType === t
                        ? 'bg-white text-purple-700 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                    }`}
                  >
                    {t === 'standard' ? tx.standard : tx.custom}
                  </button>
                ))}
              </div>
            </div>

            {/* Event Name */}
            <div className="flex flex-col gap-1">
              <label className="block text-[11px] font-medium text-slate-600">{tx.eventName}</label>
              {eventType === 'standard' ? (
                <select
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  className="w-full text-xs bg-white border border-slate-300 rounded px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 focus:border-purple-500 text-slate-900 shadow-2xs cursor-pointer"
                >
                  <option value="">{tx.selectStandardEvent}</option>
                  {META_STANDARD_EVENTS_LIST.map((ev) => <option key={ev} value={ev}>{ev}</option>)}
                </select>
              ) : (
                <input
                  type="text"
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  placeholder={tx.customEventPlaceholder}
                  className="w-full text-xs bg-white border border-slate-300 rounded px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 focus:border-purple-500 text-slate-900 shadow-2xs"
                />
              )}
            </div>

            {/* Platform */}
            <div className="flex flex-col gap-1">
              <label className="block text-[11px] font-medium text-slate-600">{tx.targetPlatform}</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full text-xs bg-white border border-slate-300 rounded px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-purple-500 focus:border-purple-500 text-slate-900 shadow-2xs cursor-pointer"
              >
                <option value="all">{tx.allPlatforms}</option>
                <option value="meta">Meta (Facebook) Pixel</option>
                <option value="google">Google Analytics (GA4)</option>
                <option value="gtm">Google Tag Manager (dataLayer)</option>
                <option value="tiktok">TikTok Pixel</option>
              </select>
            </div>

            {/* Action buttons */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleSave}
                disabled={!eventName.trim()}
                className="flex-1 py-1.5 px-3 text-xs font-medium bg-purple-600 hover:bg-purple-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white rounded transition shadow-2xs cursor-pointer"
              >
                {tx.save}
              </button>
              {isConfigured && (
                <button
                  type="button"
                  onClick={handleRemove}
                  className="px-2.5 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 border border-red-200 rounded transition cursor-pointer"
                >
                  {tx.remove}
                </button>
              )}
            </div>

            {isConfigured && (
              <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 p-2 rounded border border-slate-200">
                {tx.summary(
                  existingPayload!.eventName ?? '',
                  !existingPayload!.provider || existingPayload!.provider === 'all'
                    ? tx.allPlatforms.toLowerCase()
                    : existingPayload!.provider,
                )}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface SimpleAppearanceSectionProps {
  nodeType: string;
  styles: Record<string, unknown>;
  baseStyles: Record<string, unknown>;
  onCommitStyles: (stylesPatch: Record<string, string>) => void;
  onSwitchToAdvance: () => void;
}

const SIMPLE_COLOR_SWATCHES = [
  '#0f172a',
  '#475569',
  '#ffffff',
  '#f8fafc',
  '#2563eb',
  '#16a34a',
  '#d97706',
  '#dc2626',
];

const SimpleAppearanceSection: React.FC<SimpleAppearanceSectionProps> = ({
  nodeType,
  styles,
  baseStyles,
  onCommitStyles,
  onSwitchToAdvance,
}) => {
  const { t } = useTranslation();

  const getEffectiveVal = (key: string): string => {
    const val = styles[key] ?? baseStyles[key];
    return typeof val === 'string' ? val : typeof val === 'number' ? `${val}px` : '';
  };

  const colorVal = getEffectiveVal('color');
  const bgVal = getEffectiveVal('backgroundColor');
  const fontSizeVal = getEffectiveVal('fontSize');
  const textAlignVal = getEffectiveVal('textAlign') || 'left';
  const borderRadiusVal = getEffectiveVal('borderRadius') || '0px';
  const paddingVal = getEffectiveVal('paddingTop') || getEffectiveVal('padding') || '0px';
  const marginBottomVal = getEffectiveVal('marginBottom') || '0px';
  const widthVal = getEffectiveVal('width') || 'auto';

  const isMediaOnly = nodeType === 'image' || nodeType === 'video' || nodeType === 'divider' || nodeType === 'spacer';

  const radiusPresets = [
    { label: '0px', value: '0px' },
    { label: '6px', value: '6px' },
    { label: '12px', value: '12px' },
    { label: '9999px', value: '9999px' },
  ];

  const spacePresets = [
    { label: '0px', value: '0px' },
    { label: '8px', value: '8px' },
    { label: '16px', value: '16px' },
    { label: '24px', value: '24px' },
    { label: '40px', value: '40px' },
  ];

  const fontSizePresets = [
    { label: '14px', value: '14px' },
    { label: '16px', value: '16px' },
    { label: '20px', value: '20px' },
    { label: '28px', value: '28px' },
    { label: '36px', value: '36px' },
  ];

  return (
    <div data-testid="simple-appearance-section" className="flex flex-col gap-3">
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden shadow-2xs">
        <div className="px-3 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center gap-2">
          <Palette className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-slate-700">{t.simpleAppearanceTitle}</span>
        </div>

        <div className="p-3 flex flex-col gap-3.5">
          {!isMediaOnly && (
            <>
              {/* Text Alignment */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {t.simpleTextAlign}
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-md border border-slate-200 bg-slate-100 p-0.5">
                  {(['left', 'center', 'right'] as const).map((align) => (
                    <button
                      key={align}
                      type="button"
                      data-testid={`simple-align-${align}`}
                      onClick={() => onCommitStyles({ textAlign: align })}
                      className={`py-1 px-2 text-xs font-medium rounded transition capitalize cursor-pointer ${
                        textAlignVal === align
                          ? 'bg-white text-blue-600 shadow-2xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {align}
                    </button>
                  ))}
                </div>
              </div>

              {/* Font Size Presets */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {t.simpleFontSize}
                </label>
                <div className="flex flex-wrap gap-1">
                  {fontSizePresets.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      data-testid={`simple-fontsize-${preset.value}`}
                      onClick={() => onCommitStyles({ fontSize: preset.value })}
                      className={`px-2 py-1 text-xs rounded border transition cursor-pointer ${
                        fontSizeVal === preset.value
                          ? 'bg-blue-50 border-blue-500 text-blue-700 font-semibold'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Text Color */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {t.simpleTextColor}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={t.simpleTextColor}
                    value={colorVal.startsWith('#') && colorVal.length === 7 ? colorVal : '#0f172a'}
                    onChange={(e) => onCommitStyles({ color: e.target.value })}
                    className="w-8 h-8 rounded border border-slate-300 bg-white p-0.5 cursor-pointer shrink-0"
                  />
                  <div className="flex items-center gap-1 flex-wrap">
                    {SIMPLE_COLOR_SWATCHES.map((swatch) => (
                      <button
                        key={`text-${swatch}`}
                        type="button"
                        title={swatch}
                        onClick={() => onCommitStyles({ color: swatch })}
                        style={{ backgroundColor: swatch }}
                        className={`w-5 h-5 rounded-full border transition cursor-pointer ${
                          colorVal.toLowerCase() === swatch
                            ? 'ring-2 ring-blue-500 border-white'
                            : 'border-slate-300 hover:scale-110'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Background Color */}
          {nodeType !== 'divider' && nodeType !== 'spacer' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-600">
                  {t.simpleBgColor}
                </label>
                {bgVal && (
                  <button
                    type="button"
                    onClick={() => onCommitStyles({ backgroundColor: '' })}
                    className="text-[11px] text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {t.resetStyle}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={t.simpleBgColor}
                  value={bgVal.startsWith('#') && bgVal.length === 7 ? bgVal : '#ffffff'}
                  onChange={(e) => onCommitStyles({ backgroundColor: e.target.value })}
                  className="w-8 h-8 rounded border border-slate-300 bg-white p-0.5 cursor-pointer shrink-0"
                />
                <div className="flex items-center gap-1 flex-wrap">
                  {SIMPLE_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={`bg-${swatch}`}
                      type="button"
                      title={swatch}
                      onClick={() => onCommitStyles({ backgroundColor: swatch })}
                      style={{ backgroundColor: swatch }}
                      className={`w-5 h-5 rounded-full border transition cursor-pointer ${
                        bgVal.toLowerCase() === swatch
                          ? 'ring-2 ring-blue-500 border-white'
                          : 'border-slate-300 hover:scale-110'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Corner Radius */}
          {nodeType !== 'divider' && nodeType !== 'spacer' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.cornerRadius}
              </label>
              <div className="grid grid-cols-4 gap-1">
                {radiusPresets.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    data-testid={`simple-radius-${preset.value}`}
                    onClick={() => onCommitStyles({ borderRadius: preset.value })}
                    className={`py-1 px-1.5 text-[11px] rounded border transition cursor-pointer truncate ${
                      borderRadiusVal === preset.value
                        ? 'bg-blue-50 border-blue-500 text-blue-700 font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Inner Spacing (Padding) */}
          {nodeType !== 'divider' && nodeType !== 'spacer' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.simplePadding}
              </label>
              <div className="grid grid-cols-5 gap-1">
                {spacePresets.map((preset) => (
                  <button
                    key={`pad-${preset.value}`}
                    type="button"
                    data-testid={`simple-padding-${preset.value}`}
                    onClick={() =>
                      onCommitStyles({
                        paddingTop: preset.value,
                        paddingRight: preset.value,
                        paddingBottom: preset.value,
                        paddingLeft: preset.value,
                      })
                    }
                    className={`py-1 px-1 text-[11px] rounded border transition cursor-pointer truncate ${
                      paddingVal === preset.value
                        ? 'bg-blue-50 border-blue-500 text-blue-700 font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Outer Bottom Spacing (Margin Bottom) */}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              {t.simpleMargin}
            </label>
            <div className="grid grid-cols-5 gap-1">
              {spacePresets.map((preset) => (
                <button
                  key={`margin-${preset.value}`}
                  type="button"
                  data-testid={`simple-margin-${preset.value}`}
                  onClick={() => onCommitStyles({ marginBottom: preset.value })}
                  className={`py-1 px-1 text-[11px] rounded border transition cursor-pointer truncate ${
                    marginBottomVal === preset.value
                      ? 'bg-blue-50 border-blue-500 text-blue-700 font-semibold'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Width */}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              {t.simpleWidth}
            </label>
            <div className="grid grid-cols-2 gap-1 rounded-md border border-slate-200 bg-slate-100 p-0.5">
              {[
                { label: t.hug, value: 'auto' },
                { label: t.fill, value: '100%' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`simple-width-${opt.value}`}
                  onClick={() => onCommitStyles({ width: opt.value })}
                  className={`py-1 px-2 text-xs font-medium rounded transition cursor-pointer ${
                    widthVal === opt.value
                      ? 'bg-white text-blue-600 shadow-2xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        data-testid="inspector-switch-to-advance"
        onClick={onSwitchToAdvance}
        className="w-full py-2 px-3 text-xs font-medium text-slate-600 hover:text-blue-600 bg-slate-50 hover:bg-blue-50/60 border border-dashed border-slate-300 hover:border-blue-300 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Settings className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{t.simpleSwitchToAdvance}</span>
      </button>
    </div>
  );
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  registry,
  className,
  document: propDocument,
  selectedNodeId: propSelectedNodeId,
  config,
  mode,
  onModeChange,
  aiConfig,
  onDiagnostic,
  trackingCredentials,
  onManageCredentials,
  onSaveTrackingSecret,
  trackingRelayUrl,
  inheritedTrackingPixels,
  inheritedTrackingPixelsLabel,
  assetProvider,
  customFieldControls: propCustomFieldControls,
}) => {
  const storeState = useEditorStore((s) => s);
  const contextCustomFieldControls = useCustomFieldControls();
  const customFieldControls = propCustomFieldControls ?? contextCustomFieldControls;
  const document = propDocument ?? storeState.document;
  // Pixels that load on this page: the document's own plus the ones the host applies.
  const activePixelCount = resolveTrackingConfig(document?.tracking, inheritedTrackingPixels).pixels.length;
  const selectedNodeId =
    propSelectedNodeId !== undefined ? propSelectedNodeId : storeState.selectedNodeId;
  const {
    viewport,
    editorMode: storeEditorMode,
    setEditorMode,
    updateNodeProps,
    updateNodeStyle,
    resetNodeStyleProperty,
    resetNodeViewportStyles,
    updateNodeStateStyle,
    updateNodeAnimation,
    updateNodeEffects,
    updateNodeFormConfig,
    updateNodeActions,
    variableCatalog,
    insertComponent,
    deleteComponent,
    selectNode,
    tableSpreadsheetMode,
    setTableSpreadsheetMode,
    inspectorTab: activeTab,
    setInspectorTab: setActiveTab,
  } = storeState;

  const effectRegistry = useEffectRegistry();
  const effectiveMode: EditorMode = mode ?? storeEditorMode ?? 'advance';
  const isSimpleMode = effectiveMode === 'simple';

  const showProps = config?.showProps !== false;
  const showTraits = config?.showTraits !== undefined ? config.showTraits !== false : !isSimpleMode;
  const showStyles = config?.showStyles !== false;
  const showStateSelector =
    config?.showStateSelector !== undefined ? config.showStateSelector !== false : !isSimpleMode;
  const allowedStyleSectors = config?.allowedStyleSectors;

  const { t, locale } = useTranslation();

  const aiTabEnabled = !!aiConfig && isAnyAiFeatureEnabled(aiConfig);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string | null>>({});
  // STORA-250 — asset manager modal state (open + which prop field it targets).
  const [assetPickerField, setAssetPickerField] = useState<string | null>(null);
  // STORA-340 — Visual Action Builder modal state
  const [isActionBuilderOpen, setIsActionBuilderOpen] = useState<boolean>(false);
  // Whether the AI tab has been opened yet — its chat panel mounts lazily (see aiPane).
  const [hasOpenedAiTab, setHasOpenedAiTab] = useState<boolean>(false);
  // Pixel Tracking modal — opened from the inspector's Pixel Tracking card
  const [isTrackingModalOpen, setIsTrackingModalOpen] = useState<boolean>(false);
  // Active pseudo-state layer for the style manager — STORA-221.
  const [activeState, setActiveState] = useState<string>('default');
  // Component props accordion open state
  const [isPropsOpen, setIsPropsOpen] = useState<boolean>(true);

  // The tab lives in the store, so fall back whenever it points at a tab this panel hides.
  useEffect(() => {
    const isAvailable =
      activeTab === 'ai' ? aiTabEnabled : activeTab === 'traits' ? showTraits : showStyles;
    if (isAvailable) return;
    if (showStyles) setActiveTab('style');
    else if (showTraits) setActiveTab('traits');
  }, [showStyles, showTraits, aiTabEnabled, activeTab, setActiveTab]);

  const node = selectedNodeId ? findNodeById(document.document, selectedNodeId) : null;
  const definition = node ? registry.get(node.type) : undefined;

  useEffect(() => {
    setFieldErrors({});
    setIsPropsOpen(true);
  }, [node?.id]);

  const tabs: Array<{ id: 'style' | 'traits' | 'ai'; label: string; icon: React.ReactNode }> = [
    ...(showStyles ? [{ id: 'style' as const, label: t.styleTab, icon: <Palette className="w-3.5 h-3.5" aria-hidden="true" /> }] : []),
    ...(showTraits ? [{ id: 'traits' as const, label: t.settingsTab, icon: <Settings className="w-3.5 h-3.5" aria-hidden="true" /> }] : []),
    ...(aiTabEnabled ? [{ id: 'ai' as const, label: t.aiTab, icon: <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> }] : []),
  ];

  // Tab bar: Style / Traits — STORA-211 — plus AI when it is configured.
  const tabBar =
    tabs.length > 1 ? (
      <div key="tab-bar" className="flex shrink-0 border-b border-slate-200 bg-slate-50 items-center justify-between">
        <div className="flex flex-1 min-w-0">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              data-testid={`inspector-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 min-w-0 px-2 py-2 text-xs font-medium transition border-b-2 flex items-center justify-center gap-1 ${
                activeTab === tab.id
                  ? 'text-blue-600 border-blue-600 bg-white'
                  : 'text-slate-500 border-transparent hover:text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="shrink-0">{tab.icon}</span>
              <span className="truncate">{tab.label}</span>
            </button>
          ))}
        </div>
        <div className="shrink-0 px-1.5">
          <LanguageSwitcher />
        </div>
      </div>
    ) : (
      <div key="tab-bar" className="flex shrink-0 justify-end border-b border-slate-200 bg-slate-50 px-3 py-1.5">
        <LanguageSwitcher />
      </div>
    );

  // The AI Chat Panel mounts the first time its tab opens, then stays mounted while another
  // tab is shown; the same `key` in both return paths below keeps it mounted across selection
  // changes too — so the chat session, agent timeline and any in-flight run survive both.
  const isAiTab = activeTab === 'ai' && aiTabEnabled;
  if (isAiTab && !hasOpenedAiTab) setHasOpenedAiTab(true);
  const aiPane = aiTabEnabled && (isAiTab || hasOpenedAiTab) ? (
    <div key="ai-pane" className={isAiTab ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
      <AiChatPanel
        aiConfig={aiConfig}
        registry={registry}
        mode="docked"
        showHeader={false}
        assetProvider={assetProvider}
        onDiagnostic={onDiagnostic}
      />
    </div>
  ) : null;

  if (!node || !definition) {
    if (!aiTabEnabled) {
      return (
        <div className={`p-3 text-xs text-slate-500 ${className || ''}`}>No element selected.</div>
      );
    }
    return (
      <div className={`flex flex-col h-full min-h-0 overflow-hidden text-sm text-slate-900 ${className || ''}`}>
        {tabBar}
        {aiPane}
        {!isAiTab && <div key="empty" className="p-3 text-xs text-slate-500">No element selected.</div>}
      </div>
    );
  }

  const setError = (key: string, error: string | null) => {
    setFieldErrors((prev) => ({ ...prev, [key]: error }));
  };

  const commitProp = (field: ComponentFieldDefinition, value: unknown, isBlur = true) => {
    const errorKey = `prop:${field.name}`;
    if (!isBlur) {
      // While typing / focused: allow temporary empty state without showing red error banner
      if (typeof value === 'string' && value.trim() === '') {
        setError(errorKey, null);
        return;
      }
      const result = updateNodeProps(node.id, { [field.name]: value }, registry);
      if (result.success) {
        setError(errorKey, null);
      }
      return;
    }

    // On blur: validate and commit final value
    const result = updateNodeProps(node.id, { [field.name]: value }, registry);
    setError(errorKey, result.success ? null : result.error ?? 'Invalid value.');
  };

  const renderPropControl = (field: ComponentFieldDefinition) => {
    const currentValue = node.props?.[field.name];
    const errorKey = `prop:${field.name}`;

    switch (field.type) {
      case 'boolean':
        return (
          <input
            type="checkbox"
            checked={Boolean(currentValue)}
            onChange={(e) => commitProp(field, e.target.checked, true)}
          />
        );
      case 'select':
        return (
          <select
            value={String(currentValue ?? '')}
            onChange={(e) => {
              const option = field.options?.find((o) => String(o.value) === e.target.value);
              commitProp(field, option ? option.value : e.target.value, true);
            }}
            className="w-full text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          >
            {(field.options ?? []).map((opt) => {
              let optLabel = opt.label;
              if (definition?.type === 'heading' && field.name === 'level') {
                const lvlKey = `h${opt.value}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
                if (t[lvlKey]) {
                  optLabel = t[lvlKey];
                }
              }
              return (
                <option key={String(opt.value)} value={String(opt.value)}>
                  {optLabel}
                </option>
              );
            })}
          </select>
        );
      case 'color':
        return (
          <input
            type="color"
            value={typeof currentValue === 'string' ? currentValue : '#000000'}
            onChange={(e) => commitProp(field, e.target.value, true)}
            className="w-full h-8 cursor-pointer rounded border border-slate-300 bg-white p-1"
          />
        );
      case 'custom':
        return (
          <CustomPropControl
            field={field}
            node={node}
            document={document}
            locale={locale}
            controls={customFieldControls}
            onCommit={(value) => {
              const result = updateNodeProps(node.id, { [field.name]: value }, registry);
              const error = result.success ? null : result.error ?? 'Invalid value.';
              setError(errorKey, error);
              return error === null ? { success: true } : { success: false, error };
            }}
            onDiagnostic={onDiagnostic}
            unknownControlNotice={t.customFieldUnknownControl}
            controlErrorNotice={t.customFieldControlError}
          />
        );
      case 'datetime':
        return <DateTimePropControl field={field} value={currentValue} onCommit={commitProp} />;
      case 'number':
        return (
          <NumberPropControl
            nodeId={node.id}
            field={field}
            value={currentValue}
            onCommit={commitProp}
            setError={(err) => setError(errorKey, err)}
          />
        );
      case 'action':
        return (
          <ActionPropControl
            nodeId={node.id}
            field={field}
            value={currentValue}
            document={document}
            onCommit={commitProp}
            onOpenActionBuilder={() => setIsActionBuilderOpen(true)}
            setError={(err) => setError(errorKey, err)}
          />
        );
      case 'image':
      case 'json':
        return (
          <textarea
            defaultValue={JSON.stringify(currentValue ?? null, null, 2)}
            onBlur={(e) => {
              let parsed: unknown;
              try {
                parsed = JSON.parse(e.target.value);
              } catch {
                setError(errorKey, 'Invalid JSON.');
              }
              commitProp(field, parsed, true);
            }}
            rows={3}
            className="w-full text-xs font-mono bg-white text-slate-900 border border-slate-300 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          />
        );
      case 'textarea':
        return (
          <TextAreaPropControl
            nodeId={node.id}
            field={field}
            value={currentValue}
            onCommit={commitProp}
          />
        );
      case 'string':
      default: {
        const isMediaSrcField = field.name === 'src' || field.name === 'poster';
        if (isMediaSrcField) {
          return (
            <MediaSrcPropControl
              nodeId={node.id}
              field={field}
              value={currentValue}
              onCommit={commitProp}
              onOpenAssetPicker={() => setAssetPickerField(field.name)}
              assetProvider={assetProvider}
            />
          );
        }
        return (
          <StringPropControl
            nodeId={node.id}
            field={field}
            value={currentValue}
            onCommit={commitProp}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && node.type === 'list-item' && field.name === 'text') {
                e.preventDefault();
                const location = findNodeLocation(document.document, node.id);
                if (location && location.parent && location.parent.type === 'list') {
                  insertComponent('list-item', registry, location.parent.id);
                }
              }
            }}
          />
        );
      }
    }
  };

  const activeBreakpoint = styleBreakpointFor(viewport);
  const activeLayer =
    activeState === 'default'
      ? ((node.styles?.[activeBreakpoint] as Record<string, unknown> | undefined) ?? {})
      : ((node.styles?.states?.[activeState] as Record<string, unknown> | undefined) ?? {});

  const nodeLocation = findNodeLocation(document.document, node.id);
  const parentNode = nodeLocation?.parent;
  const isParentGrid = Boolean(
    parentNode &&
    (parentNode.type === 'grid' ||
     (parentNode.styles?.base as Record<string, unknown> | undefined)?.display === 'grid' ||
     (parentNode.styles?.base as Record<string, unknown> | undefined)?.display === 'inline-grid')
  );

  const handleCommitSpacing = (fieldName: string, value: string) => {
    const errorKey = `style:${fieldName}`;
    const result =
      activeState === 'default'
        ? updateNodeStyle(node.id, { [fieldName]: value }, activeBreakpoint)
        : updateNodeStateStyle(node.id, { [fieldName]: value }, activeState);
    setError(errorKey, result.success ? null : result.error ?? 'Invalid value.');
  };

  const handleResetStyles = (properties?: string[]) => {
    if (!node) return;
    const targetProps = properties && properties.length > 0 ? properties : Object.keys(activeLayer);
    const resetMap = targetProps.reduce<Record<string, string>>((acc, p) => {
      acc[p] = '';
      return acc;
    }, {});
    if (activeState === 'default') {
      updateNodeStyle(node.id, resetMap, activeBreakpoint);
    } else {
      updateNodeStateStyle(node.id, resetMap, activeState);
    }
  };

  const handleAddListItem = (e?: React.SyntheticEvent) => {
    if (e) e.preventDefault();
    const result = insertComponent('list-item', registry, node.id);
    if (result.success && result.nodeId) {
      setTimeout(() => {
        const el = window.document.getElementById(`list-item-input-${result.nodeId}`);
        if (el) {
          (el as HTMLInputElement).focus();
          (el as HTMLInputElement).select();
        }
      }, 50);
    }
  };

  const handleCommitTrait = (traitName: string, value: unknown) => {
    const result = updateNodeProps(node.id, { [traitName]: value }, registry);
    setError(`trait:${traitName}`, result.success ? null : result.error ?? 'Invalid value.');
  };

  const handleSwitchToAdvance = () => {
    setEditorMode('advance');
    onModeChange?.('advance');
  };

  // Effects aren't tied to a breakpoint or state, so the same sector shows in both modes.
  const effectsSector = effectRegistry ? (
    <EffectsSector
      key={node.id}
      node={node}
      registry={effectRegistry}
      error={fieldErrors.effects ?? undefined}
      onChange={(effects) => {
        const result = updateNodeEffects(node.id, effects);
        setError('effects', result.success ? null : (result.error ?? null));
      }}
    />
  ) : null;

  return (
    <div className={`flex flex-col h-full min-h-0 overflow-hidden text-sm text-slate-900 ${className || ''}`}>
      {/* STORA-250 — Asset Manager Modal: picking an asset updates the target prop instantly. */}
      {assetPickerField && (
        <AssetManagerModal
          isOpen
          onClose={() => setAssetPickerField(null)}
          onSelect={(url) => {
            const result = updateNodeProps(node.id, { [assetPickerField]: url }, registry);
            setError(`prop:${assetPickerField}`, result.success ? null : result.error ?? 'Invalid value.');
          }}
          assetProvider={assetProvider}
        />
      )}
      {/* STORA-340 — Action Builder Modal */}
      {isActionBuilderOpen && (
        <ActionBuilderModal
          isOpen
          onClose={() => setIsActionBuilderOpen(false)}
          nodeId={node.id}
        />
      )}
      {/* Pixel Tracking Modal — opened from the inspector Pixel section */}
      {isTrackingModalOpen && (
        <TrackingSettingsModal
          isOpen
          onClose={() => setIsTrackingModalOpen(false)}
          credentials={trackingCredentials}
          onManageCredentials={onManageCredentials}
          onSaveTrackingSecret={onSaveTrackingSecret}
          trackingRelayUrl={trackingRelayUrl}
          inheritedPixels={inheritedTrackingPixels}
          inheritedPixelsSource={inheritedTrackingPixelsLabel}
        />
      )}
      {tabBar}
      {aiPane}

      <div key="body" className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col gap-4 p-3 min-w-0 ${isAiTab ? 'hidden' : ''}`}>
      {/* STORA-340 — Interactivity & Action Builder Card (Advance mode only) */}
      {!isSimpleMode && (
        <>
          <div className="pb-3 border-b border-slate-200 shrink-0">
            <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200 hover:border-blue-300 transition">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-md bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-slate-700 leading-tight">Interactivity &amp; Actions</span>
                  <span className="text-[10px] text-slate-500 truncate">
                    {node.actions && node.actions.length > 0
                      ? `${node.actions.reduce((sum, p) => sum + p.steps.length, 0)} step(s) across ${node.actions.length} trigger(s)`
                      : 'No actions configured'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                data-testid="open-action-builder-btn"
                onClick={() => setIsActionBuilderOpen(true)}
                className="px-2.5 py-1 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
              >
                <Zap className="w-3 h-3" />
                <span>Actions</span>
                {node.actions && node.actions.length > 0 && (
                  <span className="ml-0.5 px-1 py-0.2 text-[9px] font-bold bg-blue-600 text-white rounded-full">
                    {node.actions.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* ── Pixel Tracking section — separate from action events ───────── */}
          <div className="pb-3 border-b border-slate-200 shrink-0">
            <div className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200 hover:border-purple-300 transition">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-md bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
                  <Radio className="w-3.5 h-3.5" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs font-semibold text-slate-700 leading-tight">Pixel Tracking</span>
                  <span className="text-[10px] text-slate-500 truncate">
                    {document?.tracking?.enabled === false
                      ? 'Tracking disabled'
                      : activePixelCount > 0
                        ? `${activePixelCount} pixel${activePixelCount === 1 ? '' : 's'} active`
                        : 'No pixel configured yet'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                data-testid="open-pixel-tracking-btn"
                onClick={() => setIsTrackingModalOpen(true)}
                className="px-2.5 py-1 text-xs font-medium text-purple-600 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-md transition flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
              >
                <Radio className="w-3 h-3" />
                <span>Pixel</span>
                {document?.tracking?.enabled !== false && activePixelCount > 0 && (
                  <span className="ml-0.5 px-1 py-0.2 text-[9px] font-bold bg-purple-600 text-white rounded-full">
                    {activePixelCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* ── Per-element pixel event — fires on click via executeNodeActions ── */}
          <NodePixelEventSection
            nodeId={node.id}
            actions={node.actions}
            onUpdateActions={(actions) => updateNodeActions(node.id, actions)}
          />
        </>
      )}

      {node.type === 'list' && (
        <div className="pb-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
              List Items ({node.children?.length ?? 0})
            </div>
            <button
              type="button"
              onClick={handleAddListItem}
              className="px-2 py-1 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition"
            >
              + Add Item
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {(!node.children || node.children.length === 0) && (
              <div className="text-xs text-slate-400 italic">No items yet. Click "+ Add Item" or press Enter.</div>
            )}
            {node.children?.map((child, idx) => (
              <div
                key={child.id}
                className="flex items-center gap-1.5 bg-slate-50 p-1.5 rounded border border-slate-200"
              >
                <span className="text-[11px] font-mono text-slate-400 w-4 text-center">{idx + 1}.</span>
                <input
                  id={`list-item-input-${child.id}`}
                  type="text"
                  value={typeof child.props?.text === 'string' ? child.props.text : ''}
                  onChange={(e) => updateNodeProps(child.id, { text: e.target.value }, registry)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddListItem(e);
                    }
                  }}
                  placeholder={`Item ${idx + 1}`}
                  className="flex-1 text-xs bg-white text-slate-900 border border-slate-300 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button
                  type="button"
                  title="Select Item"
                  onClick={() => selectNode(child.id)}
                  className="p-1 text-slate-400 hover:text-blue-600 rounded flex items-center justify-center"
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  title="Delete Item"
                  onClick={() => deleteComponent(child.id)}
                  className="p-1 text-slate-400 hover:text-red-600 rounded flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {node.type === 'table' && (
        <div className="pb-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
              Spreadsheet Grid
            </div>
            <div className="flex items-center gap-1">
              {tableSpreadsheetMode === 'docked' ? (
                <button
                  type="button"
                  onClick={() => setTableSpreadsheetMode('floating')}
                  className="px-2 py-0.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition"
                  title="Pop out to floating window"
                >
                  Pop out (Float)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setTableSpreadsheetMode('docked')}
                  className="px-2 py-0.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition"
                  title="Dock grid into inspector"
                >
                  Dock Grid Here
                </button>
              )}
            </div>
          </div>

          {tableSpreadsheetMode === 'docked' ? (
            <div className="mb-2">
              <TableSpreadsheetEditor
                registry={registry}
                tableNode={node}
                mode="docked"
                onToggleMode={() => setTableSpreadsheetMode('floating')}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 mb-2">
              <div className="flex items-center justify-between p-2 bg-blue-50/70 border border-blue-200 rounded text-xs text-blue-800">
                <span className="font-medium flex items-center gap-1.5">
                  <ComponentIcon iconOrType="table" size={13} />
                  <span>
                    {tableSpreadsheetMode === 'floating'
                      ? 'Grid is Floating on Canvas'
                      : 'Grid is Hidden'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTableSpreadsheetMode(
                      tableSpreadsheetMode === 'floating' ? 'docked' : 'floating',
                    )
                  }
                  className="px-2 py-0.5 text-xs font-medium bg-white text-blue-700 hover:bg-blue-100 rounded border border-blue-300 transition"
                >
                  {tableSpreadsheetMode === 'floating' ? 'Dock Here' : 'Open Float Grid'}
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between mb-2 mt-3">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
              Table Rows ({node.children?.length ?? 0})
            </div>
            <button
              type="button"
              onClick={() => {
                const cellCount = node.children?.[0]?.children?.length || 2;
                const result = insertComponent('table-row', registry, node.id);
                if (result.success && result.nodeId) {
                  for (let i = 0; i < cellCount; i++) {
                    insertComponent('table-cell', registry, result.nodeId);
                  }
                }
              }}
              className="px-2 py-1 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition"
            >
              + Add Row
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {(!node.children || node.children.length === 0) && (
              <div className="text-xs text-slate-400 italic">No rows yet. Click "+ Add Row" to add one.</div>
            )}
            {node.children?.map((row, idx) => (
              <div
                key={row.id}
                className="flex items-center justify-between bg-slate-50 px-2 py-1.5 rounded border border-slate-200 text-xs"
              >
                <span className="font-medium text-slate-700">
                  Row {idx + 1} ({row.children?.length ?? 0} cells)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => insertComponent('table-cell', registry, row.id)}
                    className="px-1.5 py-0.5 text-[11px] text-blue-600 bg-blue-50 hover:bg-blue-100 rounded"
                    title="Add Cell to Row"
                  >
                    + Cell
                  </button>
                  <button
                    type="button"
                    title="Select Row"
                    onClick={() => selectNode(row.id)}
                    className="p-1 text-slate-400 hover:text-blue-600 rounded flex items-center justify-center"
                  >
                    <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title="Delete Row"
                    onClick={() => deleteComponent(row.id)}
                    className="p-1 text-slate-400 hover:text-red-600 rounded flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {node.type === 'table-row' && (
        <div className="pb-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center justify-between mb-2">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
              Row Cells ({node.children?.length ?? 0})
            </div>
            <button
              type="button"
              onClick={() => insertComponent('table-cell', registry, node.id)}
              className="px-2 py-1 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded border border-blue-200 transition"
            >
              + Add Cell
            </button>
          </div>
        </div>
      )}

      {activeTab === 'style' && (
        <>
          {showProps && definition.propFields && definition.propFields.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden shadow-2xs transition-colors mb-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsPropsOpen((v) => !v)}
                aria-expanded={isPropsOpen}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left bg-slate-50/70 hover:bg-slate-100/70 transition cursor-pointer select-none border-0 m-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-slate-500 shrink-0 flex items-center justify-center">
                    <ComponentIcon iconOrType={definition.icon || 'settings'} size={14} />
                  </span>
                  <span className="text-xs font-semibold text-slate-700 truncate leading-normal">
                    {definition.type === 'heading'
                      ? t.textSettings
                      : t.componentSettings(definition.label)}
                  </span>
                </div>
                <span
                  className={`text-slate-400 shrink-0 transform transition-transform duration-200 ${
                    isPropsOpen ? 'rotate-180' : 'rotate-0'
                  }`}
                >
                  <ComponentIcon iconOrType="chevron-down" size={13} />
                </span>
              </button>

              {isPropsOpen && (
                <div className="p-3 border-t border-slate-100 bg-white flex flex-col gap-3 animate-fadeIn">
                  {definition.propFields.map((field) => {
                    const currentValue = node.props?.[field.name];
                    const bound = isVariableBinding(currentValue);
                    const fieldLabel =
                      definition.type === 'heading' && field.name === 'level'
                        ? t.titleSize
                        : field.label;
                    return (
                      <div key={field.name}>
                        <label className="block text-xs font-medium text-slate-600 mb-1">{fieldLabel}</label>
                        {!bound && renderPropControl(field)}
                        {(!isSimpleMode || bound) && isBindableField(field) && (
                          <VariableBindingControl
                            field={field}
                            currentValue={currentValue}
                            catalog={variableCatalog}
                            onBind={(key) => {
                              const currentFallback =
                                typeof currentValue === 'string' && currentValue.trim().length > 0
                                  ? currentValue
                                  : (definition.defaultProps?.[field.name] as string | undefined) ??
                                    (field.defaultValue as string | undefined);
                              commitProp(field, toBindingValue(key, currentFallback), true);
                            }}
                            onRevert={() => {
                              const fallback =
                                isVariableBinding(currentValue) && currentValue.fallback !== undefined
                                  ? currentValue.fallback
                                  : (definition.defaultProps?.[field.name] as unknown) ??
                                    field.defaultValue ??
                                    '';
                              commitProp(field, fallback, true);
                            }}
                            onUpdateFallback={(fallback) => {
                              if (isVariableBinding(currentValue)) {
                                commitProp(field, { ...currentValue, fallback: fallback || undefined }, true);
                              }
                            }}
                          />
                        )}
                        <ErrorText message={fieldErrors[`prop:${field.name}`]} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {showStyles && (
            isSimpleMode ? (
              <>
                <SimpleAppearanceSection
                  nodeType={node.type}
                  styles={activeLayer}
                  baseStyles={(node.styles?.base as Record<string, unknown> | undefined) ?? {}}
                  onCommitStyles={(stylesPatch) => {
                    updateNodeStyle(node.id, stylesPatch, activeBreakpoint);
                  }}
                  onSwitchToAdvance={handleSwitchToAdvance}
                />
                {effectsSector}
              </>
            ) : (
              <div className="pt-2 border-t border-slate-200 min-w-0 max-w-full shrink-0">
                {/* Active state warning badge — STORA-223 */}
                {activeState !== 'default' && <StateEditingBadge state={activeState} />}
                {/* Pseudo-state selector — STORA-221 */}
                {showStateSelector && (
                  <div className="flex items-center gap-2 mb-2">
                    <label
                      htmlFor="style-state-selector"
                      className="text-xs font-semibold text-slate-500 uppercase tracking-wide shrink-0"
                    >
                      {t.stateLabel}
                    </label>
                    <select
                      id="style-state-selector"
                      value={activeState}
                      onChange={(e) => setActiveState(e.target.value)}
                      className={`flex-1 text-xs rounded px-2 py-1.5 border focus:outline-none focus:ring-1 transition cursor-pointer ${
                        activeState !== 'default'
                          ? 'bg-amber-50 text-amber-900 border-amber-400 focus:ring-amber-400 focus:border-amber-400'
                          : 'bg-white text-slate-900 border-slate-300 hover:border-slate-400 focus:ring-blue-500 focus:border-blue-500 shadow-xs'
                      }`}
                    >
                      <option value="default">{t.normal}</option>
                      <option value=":hover">{t.hover}</option>
                      <option value=":active">{t.pressed}</option>
                      <option value=":focus">{t.focused}</option>
                    </select>
                  </div>
                )}
                <StyleManagerAccordion
                  key={`${node.id}-${activeBreakpoint}-${activeState}`}
                  styles={activeLayer}
                  baseStyles={(node.styles?.base as Record<string, unknown> | undefined) ?? {}}
                  animation={node.animation}
                  allowedSectors={allowedStyleSectors}
                  nodeType={node.type}
                  isParentGrid={isParentGrid}
                  onCommitStyle={handleCommitSpacing}
                  onResetProperty={(prop) => {
                    if (activeBreakpoint !== 'base') {
                      resetNodeStyleProperty(node.id, prop, activeBreakpoint);
                    }
                  }}
                  onResetAllOverrides={() => {
                    if (activeBreakpoint !== 'base') {
                      resetNodeViewportStyles(node.id, activeBreakpoint);
                    }
                  }}
                  onCommitAnimation={(anim) => {
                    const result = updateNodeAnimation(node.id, anim);
                    if (!result.success && result.error) {
                      setError('animation', result.error);
                    }
                  }}
                  onResetAnimation={() => {
                    updateNodeAnimation(node.id, null);
                  }}
                  onReplayAnimation={() => {
                    if (node?.id) {
                      replayNodeAnimation(node.id);
                    }
                  }}
                  errors={fieldErrors}
                  breakpoint={activeBreakpoint}
                  assetProvider={assetProvider}
                />
                {effectsSector}
              </div>
            )
          )}
        </>
      )}

      {activeTab === 'traits' && showTraits && (
        <TraitsPanel
          registry={registry}
          document={document}
          selectedNodeId={node.id}
          onCommitTrait={handleCommitTrait}
          onUpdateFormConfig={(cfg) => {
            const result = updateNodeFormConfig(node.id, cfg);
            if (!result.success && result.error) {
              setError('formConfig', result.error);
            }
          }}
          className="p-0"
          assetProvider={assetProvider}
        />
      )}
      </div>
    </div>
  );
};
