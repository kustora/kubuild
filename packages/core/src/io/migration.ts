import {
  PageDocument,
  PageDocumentSchema,
  CURRENT_SCHEMA_VERSION,
  SCHEMA_NAME,
  ResponsiveStyles,
  getCanonicalTextPropRule,
} from '@kubuild/schema';
import { deepClone } from '../document/command-tree-utils.js';
import { validateDocument } from '../validation/validator.js';
import { stripDocumentTrackingSecretsInPlace } from './tracking-sanitizer.js';
import { convertDocumentTrackingProvidersInPlace } from '../runtime/tracking-pixels.js';

export type MigrationErrorCode =
  | 'NO_MIGRATION_PATH'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'INVALID_SOURCE_DOCUMENT'
  | 'MIGRATION_EXECUTION_FAILED';

export interface MigrationError {
  code: MigrationErrorCode;
  message: string;
  sourceVersion: string;
  targetVersion: string;
  details?: Record<string, unknown>;
}

export type MigrationWarningCode =
  | 'TRACKING_SECRET_REMOVED'
  | 'PROP_ALIAS_MIGRATED'
  | 'TRACKING_PROVIDERS_CONVERTED';

/**
 * Non-fatal note emitted by a migration step (the migration still succeeds).
 */
export interface MigrationWarning {
  code: MigrationWarningCode | (string & {});
  message: string;
  /** Step that emitted the warning, e.g. "1.0.0->1.1.0". */
  step?: string;
  /** Dotted document paths affected. */
  paths?: string[];
}

export interface MigrationDiagnostic {
  success: boolean;
  sourceVersion: string;
  targetVersion: string;
  migrationPath: string[];
  stepsApplied: number;
  dryRun: boolean;
  errors?: MigrationError[];
  /** Non-fatal notes, e.g. tracking secrets stripped from the document. */
  warnings?: MigrationWarning[];
}

export interface MigrationResult {
  success: boolean;
  document?: PageDocument;
  diagnostic: MigrationDiagnostic;
}

export interface MigrateOptions {
  /**
   * Target schema version (defaults to CURRENT_SCHEMA_VERSION).
   */
  targetVersion?: string;
  /**
   * If true, validates path and simulates migration without modifying production data.
   */
  dryRun?: boolean;
  /**
   * Custom migration registry (defaults to defaultMigrationRegistry).
   */
  registry?: MigrationRegistry;
  /**
   * Validate document with schema validator after migration (default: true).
   */
  validate?: boolean;
}

/** Context handed to each migration step. */
export interface MigrationStepContext {
  /** Records a non-fatal warning on the final `MigrationDiagnostic`. */
  warn: (warning: MigrationWarning) => void;
}

export type MigrationFunction = (
  rawDoc: Record<string, unknown>,
  context: MigrationStepContext,
) => Record<string, unknown>;

export interface MigrationStep {
  fromVersion: string;
  toVersion: string;
  migrate: MigrationFunction;
  description?: string;
}

/**
 * Migration Registry to manage version transition steps.
 */
export class MigrationRegistry {
  private steps: Map<string, MigrationStep> = new Map();

  /**
   * Register a migration step from one version to another.
   */
  register(step: MigrationStep): void {
    const key = this.getKey(step.fromVersion, step.toVersion);
    this.steps.set(key, step);
  }

  private getKey(fromVersion: string, toVersion: string): string {
    return `${fromVersion}->${toVersion}`;
  }

  /**
   * Find shortest path of versions to migrate from source to target using BFS.
   */
  findPath(sourceVersion: string, targetVersion: string): string[] | null {
    if (sourceVersion === targetVersion) {
      return [sourceVersion];
    }

    const queue: { version: string; path: string[] }[] = [
      { version: sourceVersion, path: [sourceVersion] },
    ];
    const visited = new Set<string>([sourceVersion]);

    while (queue.length > 0) {
      const { version: currentVersion, path } = queue.shift()!;

      for (const step of this.steps.values()) {
        if (step.fromVersion === currentVersion) {
          const nextVersion = step.toVersion;
          if (nextVersion === targetVersion) {
            return [...path, nextVersion];
          }

          if (!visited.has(nextVersion)) {
            visited.add(nextVersion);
            queue.push({ version: nextVersion, path: [...path, nextVersion] });
          }
        }
      }
    }

    return null;
  }

  /**
   * Check if a valid migration path exists between source and target versions.
   */
  hasPath(sourceVersion: string, targetVersion: string): boolean {
    return this.findPath(sourceVersion, targetVersion) !== null;
  }

  /**
   * Get the migration step handler for a direct version step.
   */
  getStep(fromVersion: string, toVersion: string): MigrationStep | undefined {
    return this.steps.get(this.getKey(fromVersion, toVersion));
  }
}

/**
 * Helper to recursively migrate legacy flat styles: { color: 'red' } to responsive: { base: { color: 'red' } }
 */
function convertNodeStylesToResponsive(node: Record<string, unknown>): void {
  if (node.styles && typeof node.styles === 'object' && !Array.isArray(node.styles)) {
    const styles = node.styles as Record<string, unknown>;
    const hasBreakpointKeys = 'base' in styles || 'desktop' in styles || 'tablet' in styles || 'mobile' in styles;
    if (!hasBreakpointKeys) {
      node.styles = {
        base: { ...styles },
      } as ResponsiveStyles;
    }
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      if (child && typeof child === 'object') {
        convertNodeStylesToResponsive(child as Record<string, unknown>);
      }
    }
  }
}

// Built-in Default Registry
export const defaultMigrationRegistry = new MigrationRegistry();

// 1. Migration from 0.1.0 -> 1.0.0 (Alpha to v1)
defaultMigrationRegistry.register({
  fromVersion: '0.1.0',
  toVersion: '1.0.0',
  description: 'Migrate alpha 0.1.0 schema (root node key, flat styles) to v1.0.0',
  migrate: (rawDoc: Record<string, unknown>) => {
    const migrated = deepClone(rawDoc);
    migrated.schema = SCHEMA_NAME;
    migrated.version = '1.0.0';

    // Migrate root node key: legacy used 'root' instead of 'document'
    if (migrated.root && !migrated.document) {
      migrated.document = migrated.root;
      delete migrated.root;
    }

    // Default metadata
    if (!migrated.metadata || typeof migrated.metadata !== 'object') {
      migrated.metadata = {
        title: 'Migrated Page',
        description: '',
        author: '',
        tags: [],
        category: 'general',
        version: '1.0.0',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } else {
      const meta = migrated.metadata as Record<string, unknown>;
      meta.title = meta.title || 'Migrated Page';
      meta.tags = Array.isArray(meta.tags) ? meta.tags : [];
      meta.version = '1.0.0';
    }

    // Migrate node tree flat styles
    if (migrated.document && typeof migrated.document === 'object') {
      convertNodeStylesToResponsive(migrated.document as Record<string, unknown>);
    }

    return migrated;
  },
});

// 2. Migration from 0.2.0 -> 1.0.0
defaultMigrationRegistry.register({
  fromVersion: '0.2.0',
  toVersion: '1.0.0',
  description: 'Migrate 0.2.0 schema to v1.0.0',
  migrate: (rawDoc: Record<string, unknown>) => {
    const migrated = deepClone(rawDoc);
    migrated.schema = SCHEMA_NAME;
    migrated.version = '1.0.0';

    if (migrated.document && typeof migrated.document === 'object') {
      convertNodeStylesToResponsive(migrated.document as Record<string, unknown>);
    }

    return migrated;
  },
});

// 3. Migration from 0.9.0 -> 1.0.0 (Beta to v1)
defaultMigrationRegistry.register({
  fromVersion: '0.9.0',
  toVersion: '1.0.0',
  description: 'Migrate 0.9.0 beta schema to v1.0.0',
  migrate: (rawDoc: Record<string, unknown>) => {
    const migrated = deepClone(rawDoc);
    migrated.schema = SCHEMA_NAME;
    migrated.version = '1.0.0';

    if (!migrated.metadata || typeof migrated.metadata !== 'object') {
      migrated.metadata = {
        title: 'Migrated Page',
        description: '',
        author: '',
        tags: [],
        category: 'general',
        version: '1.0.0',
      };
    }

    return migrated;
  },
});

// 4. Shorthand "1.0" -> "1.0.0"
defaultMigrationRegistry.register({
  fromVersion: '1.0',
  toVersion: '1.0.0',
  description: 'Normalize 1.0 version string to 1.0.0',
  migrate: (rawDoc: Record<string, unknown>) => {
    const migrated = deepClone(rawDoc);
    migrated.version = '1.0.0';
    return migrated;
  },
});

// 5. 1.0.0 -> 1.1.0: tracking secrets move out of the document (host-owned, resolved by credentialId)
defaultMigrationRegistry.register({
  fromVersion: '1.0.0',
  toVersion: '1.1.0',
  description:
    'Remove tracking secrets and server destinations (capiAccessToken, accessToken, measurementProtocolSecret, serverRelayUrl, custom endpointUrl/headers) from the document',
  migrate: (rawDoc: Record<string, unknown>, context) => {
    const migrated = deepClone(rawDoc);
    migrated.version = '1.1.0';
    const removed = stripDocumentTrackingSecretsInPlace(migrated);
    if (removed.length > 0) {
      context.warn({
        code: 'TRACKING_SECRET_REMOVED',
        message:
          'Tracking secret removed; re-link credential via credentialId (secrets are now stored by the host and resolved server-side).',
        step: '1.0.0->1.1.0',
        paths: removed,
      });
    }
    return migrated;
  },
});

/**
 * Moves deprecated text-prop aliases (`content`, `label`, `quote`, ...) onto each
 * component's canonical prop name (STORA-550), in place. The canonical value becomes
 * whatever the pre-1.2.0 renderer actually displayed (its `legacyReadOrder`), so a
 * migrated document renders identically. Returns the dotted paths of rewritten props.
 */
export function canonicalizeTextPropsInPlace(root: unknown, basePath = 'document'): string[] {
  const changed: string[] = [];

  const walk = (value: unknown, path: string): void => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    const node = value as Record<string, unknown>;
    const props = node.props;
    const rule = typeof node.type === 'string' ? getCanonicalTextPropRule(node.type) : undefined;

    if (rule && props && typeof props === 'object' && !Array.isArray(props)) {
      const record = props as Record<string, unknown>;
      const presentAliases = rule.aliases.filter((alias) => record[alias] !== undefined);
      if (presentAliases.length > 0) {
        const displayedKey = rule.legacyReadOrder.find((key) => record[key] !== undefined);
        // A legacy `text` node whose only text lived in `content` rendered as <p>, not <span>;
        // keep that when the tag was implicit.
        if (
          node.type === 'text' &&
          displayedKey === 'content' &&
          record.as === undefined &&
          record.tag === undefined
        ) {
          record.as = 'p';
        }
        if (displayedKey !== undefined && displayedKey !== rule.canonical) {
          record[rule.canonical] = record[displayedKey];
        }
        for (const alias of presentAliases) {
          delete record[alias];
          changed.push(`${path}.props.${alias}`);
        }
      }
    }

    if (Array.isArray(node.children)) {
      node.children.forEach((child, index) => walk(child, `${path}.children.${index}`));
    }
  };

  walk(root, basePath);
  return changed;
}

// 6. 1.1.0 -> 1.2.0: canonical text prop names (STORA-550); `theme` becomes a known field (STORA-551)
defaultMigrationRegistry.register({
  fromVersion: '1.1.0',
  toVersion: '1.2.0',
  description:
    'Rename deprecated text prop aliases to canonical names (heading/text/paragraph/link/badge/blockquote -> text, button -> label)',
  migrate: (rawDoc: Record<string, unknown>, context) => {
    const migrated = deepClone(rawDoc);
    migrated.version = '1.2.0';
    const changed = canonicalizeTextPropsInPlace(migrated.document);
    if (changed.length > 0) {
      context.warn({
        code: 'PROP_ALIAS_MIGRATED',
        message: 'Deprecated text prop aliases were renamed to their canonical names.',
        step: '1.1.0->1.2.0',
        paths: changed,
      });
    }
    return migrated;
  },
});

// 7. 1.2.0 -> 1.3.0: multi-pixel tracking — `tracking.providers` (one config per provider) becomes `tracking.pixels[]`
defaultMigrationRegistry.register({
  fromVersion: '1.2.0',
  toVersion: '1.3.0',
  description: 'Convert tracking.providers (one config per provider) into tracking.pixels entries',
  migrate: (rawDoc: Record<string, unknown>, context) => {
    const migrated = deepClone(rawDoc);
    migrated.version = '1.3.0';
    const changed = convertDocumentTrackingProvidersInPlace(migrated);
    if (changed.length > 0) {
      context.warn({
        code: 'TRACKING_PROVIDERS_CONVERTED',
        message: 'Tracking providers were converted into pixel entries (ids "legacy-<provider>").',
        step: '1.2.0->1.3.0',
        paths: changed,
      });
    }
    return migrated;
  },
});

// 8. 1.3.0 -> 1.4.0: nodes may carry plugin-driven `effects[]` (STORA-651). Purely additive,
// so older documents need nothing beyond the version bump — the step exists so a 1.3.0
// reader refuses (rather than silently strips) a document that uses effects.
defaultMigrationRegistry.register({
  fromVersion: '1.3.0',
  toVersion: '1.4.0',
  description: 'Introduce node effects (plugin-driven runtime effects such as parallax)',
  migrate: (rawDoc: Record<string, unknown>) => {
    const migrated = deepClone(rawDoc);
    migrated.version = '1.4.0';
    return migrated;
  },
});

// 9. 1.4.0 -> 1.5.0: `metadata.seo` (STORA-663) — og/twitter fields, canonical URL, noindex,
// favicon and locale. Purely additive: only the version changes, so a 1.4.0 reader refuses a
// document that carries SEO fields instead of silently dropping them.
defaultMigrationRegistry.register({
  fromVersion: '1.4.0',
  toVersion: '1.5.0',
  description: 'Introduce document SEO & social metadata (metadata.seo)',
  migrate: (rawDoc: Record<string, unknown>) => {
    const migrated = deepClone(rawDoc);
    migrated.version = '1.5.0';
    return migrated;
  },
});

/**
 * Check whether a migration path exists between source and target versions.
 */
export function canMigrate(
  sourceVersion: string,
  targetVersion: string = CURRENT_SCHEMA_VERSION,
  registry: MigrationRegistry = defaultMigrationRegistry,
): boolean {
  if (!sourceVersion || !targetVersion) return false;
  if (sourceVersion === targetVersion) return true;
  return registry.hasPath(sourceVersion, targetVersion);
}

/**
 * Get the sequence of versions forming the migration path.
 */
export function getMigrationPath(
  sourceVersion: string,
  targetVersion: string = CURRENT_SCHEMA_VERSION,
  registry: MigrationRegistry = defaultMigrationRegistry,
): string[] | null {
  if (!sourceVersion || !targetVersion) return null;
  return registry.findPath(sourceVersion, targetVersion);
}

/**
 * Migrate a page document from an older schema version to current (or specified) schema version.
 * Supports dry-run execution, step diagnostics, and structured error reporting.
 */
export function migrateDocument(
  rawDocument: unknown,
  options: MigrateOptions = {},
): MigrationResult {
  const targetVersion = options.targetVersion ?? CURRENT_SCHEMA_VERSION;
  const dryRun = options.dryRun ?? false;
  const registry = options.registry ?? defaultMigrationRegistry;
  const validate = options.validate ?? true;

  // 1. Basic object validation
  if (!rawDocument || typeof rawDocument !== 'object' || Array.isArray(rawDocument)) {
    const error: MigrationError = {
      code: 'INVALID_SOURCE_DOCUMENT',
      message: 'Source document must be a non-null object.',
      sourceVersion: 'unknown',
      targetVersion,
    };
    return {
      success: false,
      diagnostic: {
        success: false,
        sourceVersion: 'unknown',
        targetVersion,
        migrationPath: [],
        stepsApplied: 0,
        dryRun,
        errors: [error],
      },
    };
  }

  const doc = rawDocument as Record<string, unknown>;
  const sourceVersion = typeof doc.version === 'string' ? doc.version.trim() : 'unknown';

  // 2. If already on target version
  if (sourceVersion === targetVersion) {
    const cloned = deepClone(doc) as unknown as PageDocument;
    // Defensive: a current-version document must never carry tracking secrets either.
    const removedSecrets = stripDocumentTrackingSecretsInPlace(cloned);
    const currentWarnings: MigrationWarning[] =
      removedSecrets.length > 0
        ? [
            {
              code: 'TRACKING_SECRET_REMOVED',
              message:
                'Tracking secret removed; re-link credential via credentialId (secrets are stored by the host and resolved server-side).',
              paths: removedSecrets,
            },
          ]
        : [];
    if (validate) {
      const validation = validateDocument(cloned);
      if (!validation.valid) {
        return {
          success: false,
          diagnostic: {
            success: false,
            sourceVersion,
            targetVersion,
            migrationPath: [sourceVersion],
            stepsApplied: 0,
            dryRun,
            errors: validation.errors.map((e) => ({
              code: 'INVALID_SOURCE_DOCUMENT',
              message: `Validation error: ${e.message} at ${e.path}`,
              sourceVersion,
              targetVersion,
            })),
          },
        };
      }
    }

    return {
      success: true,
      document: cloned,
      diagnostic: {
        success: true,
        sourceVersion,
        targetVersion,
        migrationPath: [sourceVersion],
        stepsApplied: 0,
        dryRun,
        ...(currentWarnings.length > 0 ? { warnings: currentWarnings } : {}),
      },
    };
  }

  // 3. Find migration path
  const path = registry.findPath(sourceVersion, targetVersion);
  if (!path || path.length <= 1) {
    const error: MigrationError = {
      code: 'NO_MIGRATION_PATH',
      message: `No migration path found from schema version "${sourceVersion}" to "${targetVersion}".`,
      sourceVersion,
      targetVersion,
    };
    return {
      success: false,
      diagnostic: {
        success: false,
        sourceVersion,
        targetVersion,
        migrationPath: [],
        stepsApplied: 0,
        dryRun,
        errors: [error],
      },
    };
  }

  // 4. If dry-run mode, simulate the steps on a private clone (so the diagnostic can report
  // what *would* change) and return without producing a document.
  if (dryRun) {
    const simulatedWarnings: MigrationWarning[] = [];
    try {
      let simulated = deepClone(doc);
      for (let i = 0; i < path.length - 1; i++) {
        const step = registry.getStep(path[i], path[i + 1]);
        if (!step) break;
        simulated = step.migrate(simulated, { warn: (w) => simulatedWarnings.push(w) });
      }
    } catch {
      // Simulation is best-effort; the real run reports execution failures.
    }
    return {
      success: true,
      diagnostic: {
        success: true,
        sourceVersion,
        targetVersion,
        migrationPath: path,
        stepsApplied: path.length - 1,
        dryRun: true,
        ...(simulatedWarnings.length > 0 ? { warnings: simulatedWarnings } : {}),
      },
    };
  }

  // 5. Execute migration path steps sequentially
  let currentDoc = deepClone(doc);
  let stepsApplied = 0;
  const warnings: MigrationWarning[] = [];
  const stepContext: MigrationStepContext = { warn: (w) => warnings.push(w) };

  for (let i = 0; i < path.length - 1; i++) {
    const fromVer = path[i];
    const toVer = path[i + 1];
    const step = registry.getStep(fromVer, toVer);

    if (!step) {
      const error: MigrationError = {
        code: 'MIGRATION_EXECUTION_FAILED',
        message: `Registered migration step for "${fromVer}" -> "${toVer}" is missing executor.`,
        sourceVersion,
        targetVersion,
      };
      return {
        success: false,
        diagnostic: {
          success: false,
          sourceVersion,
          targetVersion,
          migrationPath: path,
          stepsApplied,
          dryRun,
          errors: [error],
        },
      };
    }

    try {
      currentDoc = step.migrate(currentDoc, stepContext);
      stepsApplied++;
    } catch (err: unknown) {
      const error: MigrationError = {
        code: 'MIGRATION_EXECUTION_FAILED',
        message: `Failed executing migration step from "${fromVer}" to "${toVer}": ${err instanceof Error ? err.message : String(err)}`,
        sourceVersion,
        targetVersion,
        details: { stepFrom: fromVer, stepTo: toVer },
      };
      return {
        success: false,
        diagnostic: {
          success: false,
          sourceVersion,
          targetVersion,
          migrationPath: path,
          stepsApplied,
          dryRun,
          errors: [error],
        },
      };
    }
  }

  // 6. Validate final migrated document
  const finalDoc = currentDoc as unknown as PageDocument;
  if (validate) {
    const validation = validateDocument(finalDoc);
    if (!validation.valid) {
      return {
        success: false,
        diagnostic: {
          success: false,
          sourceVersion,
          targetVersion,
          migrationPath: path,
          stepsApplied,
          dryRun,
          errors: validation.errors.map((e) => ({
            code: 'MIGRATION_EXECUTION_FAILED',
            message: `Post-migration validation error: ${e.message} at ${e.path}`,
            sourceVersion,
            targetVersion,
          })),
        },
      };
    }
  }

  return {
    success: true,
    document: finalDoc,
    diagnostic: {
      success: true,
      sourceVersion,
      targetVersion,
      migrationPath: path,
      stepsApplied,
      dryRun: false,
      ...(warnings.length > 0 ? { warnings } : {}),
    },
  };
}
