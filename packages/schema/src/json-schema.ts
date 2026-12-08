import { z } from 'zod';
import {
  TrackingRelayRequestSchema,
  TrackingRelayResponseSchema,
  MetaTrackingSecretsSchema,
  GoogleTrackingSecretsSchema,
  TikTokTrackingSecretsSchema,
  CustomTrackingSecretsSchema,
} from './tracking.js';

/**
 * Standard JSON Schema Draft-07 representation of stora.page Document v1
 * Aligned 1:1 with TypeScript PageDocument type definition.
 */
export const PAGE_DOCUMENT_JSON_SCHEMA_V1 = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://schema.stora.page/v1/page.json',
  title: 'StoraPageDocument',
  description: 'Portable Web Page Document v1 schema definition for KUBUILD',
  type: 'object',
  required: ['schema', 'version', 'document'],
  additionalProperties: false,
  properties: {
    schema: {
      type: 'string',
      const: 'stora.page',
      description: 'Identifies the document type format',
    },
    version: {
      type: 'string',
      pattern: '^\\d+(\\.\\d+)*$',
      description: 'Schema version of the document',
      default: '1.5.0',
    },
    metadata: {
      $ref: '#/definitions/documentMetadata',
    },
    document: {
      $ref: '#/definitions/rootPageNode',
    },
    tracking: {
      $ref: '#/definitions/trackingConfig',
    },
    theme: {
      $ref: '#/definitions/theme',
    },
  },
  definitions: {
    themeTokenMap: {
      type: 'object',
      propertyNames: { pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$' },
      additionalProperties: {
        type: ['string', 'number'],
        maxLength: 512,
        pattern: '^[^;{}<>\\\\]*$',
      },
      description: 'Design tokens keyed by name. Values must not contain ; { } < > or backslashes.',
    },
    theme: {
      type: 'object',
      description:
        'Document design tokens, emitted as CSS custom properties (--kb-color-*, --kb-font-*, --kb-radius-*, --kb-space-*) and referenced from styles as var(--kb-color-<key>).',
      properties: {
        colors: { $ref: '#/definitions/themeTokenMap' },
        fonts: { $ref: '#/definitions/themeTokenMap' },
        radii: { $ref: '#/definitions/themeTokenMap' },
        spacing: { $ref: '#/definitions/themeTokenMap' },
      },
      additionalProperties: false,
    },
    trackingConfig: {
      type: 'object',
      description:
        'Tracking configuration. Contains only public ids, flags and opaque credential ids — secrets are host-owned.',
      properties: {
        enabled: { type: 'boolean', default: true },
        debugMode: { type: 'boolean', default: false },
        autoPageView: { type: 'boolean', default: true },
        defaultDelivery: { type: 'string', enum: ['both', 'client_only', 'server_only'], default: 'both' },
        pixels: {
          type: 'array',
          description: 'The document\'s own pixels — any number per provider.',
          items: {
            type: 'object',
            required: ['id', 'provider'],
            properties: {
              id: { type: 'string', minLength: 1, maxLength: 256 },
              provider: { type: 'string', enum: ['meta', 'google', 'gtm', 'tiktok', 'custom'] },
              label: { type: 'string', maxLength: 200 },
              enabled: { type: 'boolean', default: true },
              credentialId: { type: 'string', maxLength: 256 },
              pixelId: {
                type: 'string',
                maxLength: 256,
                description: 'Meta/TikTok pixel id, GA4 measurement id or GTM container id.',
              },
              serverEnabled: { type: 'boolean', default: false },
              testEventCode: { type: 'string', maxLength: 100 },
              disabledEvents: { type: 'array', items: { type: 'string', maxLength: 256 } },
            },
            additionalProperties: false,
          },
        },
        inherit: {
          type: 'object',
          description: 'Use / exclude pixels the host passes at runtime.',
          properties: {
            enabled: { type: 'boolean', default: true },
            excludedPixelIds: { type: 'array', items: { type: 'string', maxLength: 256 } },
          },
          additionalProperties: false,
        },
        providers: {
          type: 'object',
          description: 'Pre-1.3.0 one-config-per-provider shape; converted into `pixels`.',
          properties: {
            meta: {
              type: 'object',
              properties: {
                enabled: { type: 'boolean' },
                credentialId: { type: 'string' },
                pixelId: { type: 'string' },
                capiEnabled: { type: 'boolean' },
                testEventCode: { type: 'string' },
              },
              additionalProperties: false,
            },
            google: {
              type: 'object',
              properties: {
                enabled: { type: 'boolean' },
                credentialId: { type: 'string' },
                measurementId: { type: 'string' },
              },
              additionalProperties: false,
            },
            gtm: {
              type: 'object',
              properties: {
                enabled: { type: 'boolean' },
                credentialId: { type: 'string' },
                containerId: { type: 'string' },
              },
              additionalProperties: false,
            },
            tiktok: {
              type: 'object',
              properties: {
                enabled: { type: 'boolean' },
                credentialId: { type: 'string' },
                pixelId: { type: 'string' },
                eventsApiEnabled: { type: 'boolean' },
                testEventCode: { type: 'string' },
              },
              additionalProperties: false,
            },
            custom: {
              type: 'object',
              properties: {
                enabled: { type: 'boolean' },
                credentialId: { type: 'string' },
              },
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
    styleValue: {
      type: ['string', 'number', 'boolean', 'null'],
      description: 'A CSS property or design token value',
    },
    styleDefinition: {
      type: 'object',
      additionalProperties: {
        $ref: '#/definitions/styleValue',
      },
      description: 'Key-value map of style properties',
    },
    responsiveStyles: {
      type: 'object',
      properties: {
        base: { $ref: '#/definitions/styleDefinition' },
        desktop: { $ref: '#/definitions/styleDefinition' },
        tablet: { $ref: '#/definitions/styleDefinition' },
        mobile: { $ref: '#/definitions/styleDefinition' },
      },
      additionalProperties: {
        $ref: '#/definitions/styleDefinition',
      },
    },
    assetReference: {
      type: 'object',
      required: ['type', 'assetId'],
      properties: {
        type: {
          type: 'string',
          const: 'asset',
        },
        assetId: {
          type: 'string',
          minLength: 1,
        },
        filename: {
          type: 'string',
        },
        mimeType: {
          type: 'string',
        },
        fallbackUrl: {
          type: 'string',
          format: 'uri',
        },
      },
      additionalProperties: false,
    },
    variableBinding: {
      type: 'object',
      required: ['type', 'key'],
      properties: {
        type: {
          type: 'string',
          const: 'variable',
        },
        key: {
          type: 'string',
          minLength: 1,
        },
        fallback: {},
      },
      additionalProperties: false,
    },
    actionBinding: {
      type: 'object',
      required: ['type'],
      properties: {
        type: {
          type: 'string',
          minLength: 1,
        },
        payload: {
          type: 'object',
        },
      },
      additionalProperties: false,
    },
    animationConfig: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          default: 'none',
          description: 'Scroll entrance animation type (e.g. fade, fade-up, zoom-in, slide-left)',
        },
        duration: {
          type: 'number',
          minimum: 0,
          default: 600,
          description: 'Animation duration in milliseconds',
        },
        delay: {
          type: 'number',
          minimum: 0,
          default: 0,
          description: 'Animation delay in milliseconds',
        },
        easing: {
          type: 'string',
          default: 'ease-out',
          description: 'CSS animation easing / transition timing function',
        },
        once: {
          type: 'boolean',
          default: true,
          description: 'Whether scroll animation plays only once when entering viewport',
        },
        hoverEffect: {
          type: 'string',
          default: 'none',
          description: 'Hover micro-interaction effect (e.g. lift, scale, glow, tilt)',
        },
        loopEffect: {
          type: 'string',
          default: 'none',
          description: 'Continuous loop animation effect (e.g. pulse, bounce, spin, float)',
        },
      },
      additionalProperties: false,
    },
    nodeEffect: {
      type: 'object',
      required: ['plugin'],
      properties: {
        plugin: {
          type: 'string',
          pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
          description: 'Id of the host-registered effect plugin (e.g. parallax-scroll)',
        },
        enabled: {
          type: 'boolean',
          default: true,
          description: 'Disabled effects stay in the document but are not mounted',
        },
        config: {
          type: 'object',
          default: {},
          description: 'Plugin-specific plain-data configuration, validated by the plugin',
        },
      },
      additionalProperties: false,
    },
    actionStep: {
      type: 'object',
      required: ['id', 'type'],
      properties: {
        id: {
          type: 'string',
          minLength: 1,
        },
        type: {
          type: 'string',
          enum: [
            'api_request',
            'navigate',
            'set_state',
            'reset_form',
            'show_toast',
            'open_modal',
            'close_modal',
            'toggle_modal',
            'copy_clipboard',
            'custom_event',
            'track_event',
          ],
        },
        label: { type: 'string' },
        payload: { type: 'object' },
        condition: {
          type: 'object',
          required: ['field', 'operator'],
          properties: {
            field: { type: 'string', minLength: 1 },
            operator: {
              type: 'string',
              enum: [
                'equals',
                'not_equals',
                'contains',
                'not_contains',
                'is_truthy',
                'is_falsy',
                'gt',
                'gte',
                'lt',
                'lte',
                'regex',
              ],
            },
            value: {},
          },
          additionalProperties: false,
        },
        timeout: { type: 'number', minimum: 1 },
        continueOnError: { type: 'boolean' },
        onSuccess: {
          type: 'array',
          items: { $ref: '#/definitions/actionStep' },
        },
        onError: {
          type: 'array',
          items: { $ref: '#/definitions/actionStep' },
        },
      },
      additionalProperties: false,
    },
    actionPipeline: {
      type: 'object',
      required: ['id', 'trigger', 'steps'],
      properties: {
        id: {
          type: 'string',
          minLength: 1,
        },
        trigger: {
          type: 'string',
          enum: ['click', 'submit', 'change', 'blur', 'focus', 'load', 'expire'],
        },
        label: { type: 'string' },
        debounceMs: { type: 'number', minimum: 0 },
        preventDuplicate: { type: 'boolean' },
        enabled: { type: 'boolean', default: true },
        steps: {
          type: 'array',
          items: { $ref: '#/definitions/actionStep' },
          minItems: 1,
        },
      },
      additionalProperties: false,
    },
    formConfig: {
      type: 'object',
      required: ['formId'],
      properties: {
        formId: {
          type: 'string',
          minLength: 1,
        },
        resetOnSubmit: { type: 'boolean', default: false },
        scrollToFirstError: { type: 'boolean', default: true },
        validateOn: {
          type: 'string',
          enum: ['blur', 'change', 'submit'],
          default: 'blur',
        },
        initialValues: { type: 'object' },
      },
      additionalProperties: false,
    },
    node: {
      type: 'object',
      required: ['id', 'type'],
      properties: {
        id: {
          type: 'string',
          minLength: 1,
          description: 'Unique deterministic node identifier',
        },
        type: {
          type: 'string',
          minLength: 1,
          description: 'Component type identifier',
        },
        props: {
          type: 'object',
          description: 'Component props payload and bindings',
          default: {},
        },
        styles: {
          $ref: '#/definitions/responsiveStyles',
        },
        animation: {
          $ref: '#/definitions/animationConfig',
        },
        effects: {
          type: 'array',
          maxItems: 8,
          items: {
            $ref: '#/definitions/nodeEffect',
          },
          description: 'Plugin-driven runtime effects (parallax, scroll-linked transforms, ...)',
        },
        actions: {
          type: 'array',
          items: {
            $ref: '#/definitions/actionPipeline',
          },
          description: 'Multi-step action pipelines bound to component events',
        },
        formConfig: {
          $ref: '#/definitions/formConfig',
          description: 'Form container configuration and behavior',
        },
        children: {
          type: 'array',
          items: {
            $ref: '#/definitions/node',
          },
          default: [],
        },
      },
      additionalProperties: false,
    },
    rootPageNode: {
      allOf: [
        { $ref: '#/definitions/node' },
        {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              const: 'page',
              description: 'The root node type must be "page"',
            },
          },
        },
      ],
    },
    documentMetadata: {
      type: 'object',
      required: ['title'],
      properties: {
        title: {
          type: 'string',
          minLength: 1,
          default: 'Untitled Page',
        },
        description: {
          type: 'string',
          default: '',
        },
        author: {
          type: 'string',
          default: '',
        },
        createdAt: {
          type: 'string',
          format: 'date-time',
        },
        updatedAt: {
          type: 'string',
          format: 'date-time',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          default: [],
        },
        category: {
          type: 'string',
          default: 'general',
        },
        version: {
          type: 'string',
          default: '1.0.0',
        },
        custom: {
          type: 'object',
        },
        seo: {
          $ref: '#/definitions/seoMetadata',
        },
      },
      additionalProperties: false,
    },
    seoImageSource: {
      description:
        'Image for SEO/social tags: an absolute http(s) URL, a host asset: URI or an asset reference (resolved by the host).',
      oneOf: [
        { type: 'string', maxLength: 2048, pattern: '^[hH][tT][tT][pP][sS]?://' },
        { type: 'string', maxLength: 2048, pattern: '^[aA][sS][sS][eE][tT]:[^\\s"\'<>]+$' },
        { $ref: '#/definitions/assetReference' },
      ],
    },
    seoMetadata: {
      type: 'object',
      description: 'SEO & social sharing fields (schema 1.5.0). Fallbacks (ogTitle <- title, ...) are applied at render time.',
      properties: {
        ogTitle: { type: 'string', maxLength: 300 },
        ogDescription: { type: 'string', maxLength: 1000 },
        ogImage: { $ref: '#/definitions/seoImageSource' },
        canonicalUrl: { type: 'string', maxLength: 2048, pattern: '^[hH][tT][tT][pP][sS]?://' },
        noindex: { type: 'boolean' },
        favicon: { $ref: '#/definitions/seoImageSource' },
        locale: { type: 'string', pattern: '^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$' },
        twitterCard: { type: 'string', enum: ['summary', 'summary_large_image'] },
      },
      additionalProperties: false,
    },
  },
} as const;

export function getPageDocumentJsonSchema() {
  return PAGE_DOCUMENT_JSON_SCHEMA_V1;
}

/**
 * Standard JSON Schema Draft-07 representation of stora.page Package Manifest v1
 * Aligned 1:1 with TypeScript Manifest type definition.
 */
export const MANIFEST_JSON_SCHEMA_V1 = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://schema.stora.page/v1/manifest.json',
  title: 'StoraPackageManifest',
  description: 'Portable Package Manifest v1 schema definition for KUBUILD (.stora)',
  type: 'object',
  required: ['schemaVersion', 'packageVersion', 'builderCompatibility', 'requiredComponents', 'requiredCapabilities', 'assets'],
  additionalProperties: false,
  properties: {
    schema: {
      type: 'string',
      const: 'stora.page',
      description: 'Schema identifier',
      default: 'stora.page',
    },
    schemaVersion: {
      type: 'string',
      pattern: '^\\d+(\\.\\d+)*$',
      description: 'Document schema version',
      default: '1.0.0',
    },
    packageVersion: {
      type: 'string',
      pattern: '^\\d+(\\.\\d+)*$',
      description: 'Package version',
      default: '1.0.0',
    },
    builderCompatibility: {
      type: 'string',
      description: 'Minimum or range of builder versions compatible with this package',
      default: '>=0.1.0',
    },
    requiredComponents: {
      type: 'array',
      items: { type: 'string' },
      description: 'List of custom component types required by the page',
      default: [],
    },
    requiredCapabilities: {
      type: 'array',
      items: { type: 'string' },
      description: 'List of capabilities required by components in the page',
      default: [],
    },
    assets: {
      type: 'array',
      items: { $ref: '#/definitions/manifestAssetItem' },
      description: 'Inventory of local assets packaged within the archive',
      default: [],
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO timestamp when the package was created',
    },
  },
  definitions: {
    manifestAssetItem: {
      type: 'object',
      required: ['id', 'path', 'mimeType', 'size'],
      properties: {
        id: {
          type: 'string',
          minLength: 1,
          description: 'Unique asset identifier',
        },
        path: {
          type: 'string',
          minLength: 1,
          description: 'Relative archive path to asset file (e.g. assets/hero.png)',
        },
        mimeType: {
          type: 'string',
          minLength: 1,
          description: 'MIME type of the asset',
        },
        size: {
          type: 'number',
          minimum: 0,
          description: 'Asset size in bytes',
        },
        checksum: {
          type: 'string',
          description: 'SHA-256 or algorithm-prefixed checksum (e.g. sha256:...)',
        },
      },
      additionalProperties: false,
    },
  },
} as const;

export function getManifestJsonSchema() {
  return MANIFEST_JSON_SCHEMA_V1;
}

/**
 * Standard JSON Schema Draft-07 representation of Template Record v1
 * Aligned 1:1 with TypeScript TemplateRecord type definition.
 */
export const TEMPLATE_RECORD_JSON_SCHEMA_V1 = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://schema.stora.page/v1/template.json',
  title: 'StoraTemplateRecord',
  description: 'Reusable Page Template Record v1 schema definition for KUBUILD',
  type: 'object',
  required: ['id', 'name'],
  additionalProperties: false,
  properties: {
    id: {
      type: 'string',
      minLength: 1,
      description: 'Unique template identifier',
    },
    name: {
      type: 'string',
      minLength: 1,
      description: 'Human-readable name of the template',
    },
    description: {
      type: 'string',
      default: '',
      description: 'Detailed description of the template purpose and contents',
    },
    category: {
      type: 'string',
      default: 'general',
      description: 'Template category grouping',
    },
    tags: {
      type: 'array',
      items: { type: 'string' },
      default: [],
      description: 'Search and filter tags',
    },
    thumbnail: {
      oneOf: [
        { $ref: '#/definitions/assetReference' },
        { $ref: '#/definitions/safeThumbnailObject' },
        { type: 'string', minLength: 1 },
      ],
      description: 'Safe preview image asset reference or URL',
    },
    author: {
      type: 'string',
      default: '',
      description: 'Template creator or team',
    },
    version: {
      type: 'string',
      default: '1.0.0',
      description: 'Semantic version of the template',
    },
    document: {
      $ref: 'https://schema.stora.page/v1/page.json#',
      description: 'Embedded PageDocument snapshot (optional if packageReference provided)',
    },
    packageReference: {
      $ref: '#/definitions/templatePackageRef',
      description: 'External package/archive reference (optional if document provided)',
    },
    requirements: {
      $ref: '#/definitions/templateRequirements',
      description: 'Component and capability requirements for this template',
    },
    createdAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO creation timestamp',
    },
    updatedAt: {
      type: 'string',
      format: 'date-time',
      description: 'ISO last updated timestamp',
    },
    custom: {
      type: 'object',
      description: 'Custom host-specific serializable metadata',
    },
  },
  definitions: {
    assetReference: {
      type: 'object',
      required: ['type', 'assetId'],
      properties: {
        type: {
          type: 'string',
          const: 'asset',
        },
        assetId: {
          type: 'string',
          minLength: 1,
        },
        filename: {
          type: 'string',
        },
        mimeType: {
          type: 'string',
        },
        fallbackUrl: {
          type: 'string',
          format: 'uri',
        },
      },
      additionalProperties: false,
    },
    safeThumbnailObject: {
      type: 'object',
      required: ['url'],
      properties: {
        url: {
          type: 'string',
          minLength: 1,
        },
        alt: {
          type: 'string',
        },
        width: {
          type: 'number',
          minimum: 1,
        },
        height: {
          type: 'number',
          minimum: 1,
        },
      },
      additionalProperties: false,
    },
    templatePackageRef: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
        },
        url: {
          type: 'string',
        },
        checksum: {
          type: 'string',
        },
        format: {
          type: 'string',
          enum: ['stora', 'json'],
          default: 'stora',
        },
      },
      additionalProperties: false,
    },
    templateRequirements: {
      type: 'object',
      properties: {
        requiredComponents: {
          type: 'array',
          items: { type: 'string' },
          default: [],
        },
        requiredCapabilities: {
          type: 'array',
          items: { type: 'string' },
          default: [],
        },
      },
      additionalProperties: false,
    },
  },
} as const;

export function getTemplateRecordJsonSchema() {
  return TEMPLATE_RECORD_JSON_SCHEMA_V1;
}

/**
 * Standard JSON Schema Draft-07 representation of Action Pipeline
 * Aligned 1:1 with TypeScript ActionPipeline type definition.
 */
export const ACTION_PIPELINE_JSON_SCHEMA_V1 = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://schema.stora.page/v1/action-pipeline.json',
  title: 'StoraActionPipeline',
  description: 'Action Pipeline schema definition for KUBUILD event workflows',
  type: 'object',
  required: ['id', 'trigger', 'steps'],
  additionalProperties: false,
  properties: {
    id: {
      type: 'string',
      minLength: 1,
      description: 'Unique pipeline identifier',
    },
    trigger: {
      type: 'string',
      enum: ['click', 'submit', 'change', 'blur', 'focus', 'load', 'expire'],
      description: 'DOM or component event that triggers the action pipeline',
    },
    label: {
      type: 'string',
      description: 'Human readable label for the action pipeline',
    },
    debounceMs: {
      type: 'number',
      minimum: 0,
      description: 'Debounce duration in milliseconds',
    },
    preventDuplicate: {
      type: 'boolean',
      description: 'Prevent concurrent duplicate pipeline executions',
    },
    enabled: {
      type: 'boolean',
      default: true,
      description: 'Whether the pipeline is currently active',
    },
    steps: {
      type: 'array',
      items: { $ref: '#/definitions/actionStep' },
      minItems: 1,
      description: 'Ordered sequence of action steps to execute',
    },
  },
  definitions: {
    actionStep: {
      type: 'object',
      required: ['id', 'type'],
      properties: {
        id: {
          type: 'string',
          minLength: 1,
        },
        type: {
          type: 'string',
          enum: [
            'api_request',
            'navigate',
            'set_state',
            'reset_form',
            'show_toast',
            'open_modal',
            'close_modal',
            'toggle_modal',
            'copy_clipboard',
            'custom_event',
            'track_event',
          ],
        },
        label: { type: 'string' },
        payload: { type: 'object' },
        condition: {
          type: 'object',
          required: ['field', 'operator'],
          properties: {
            field: { type: 'string', minLength: 1 },
            operator: {
              type: 'string',
              enum: [
                'equals',
                'not_equals',
                'contains',
                'not_contains',
                'is_truthy',
                'is_falsy',
                'gt',
                'gte',
                'lt',
                'lte',
                'regex',
              ],
            },
            value: {},
          },
          additionalProperties: false,
        },
        timeout: { type: 'number', minimum: 1 },
        continueOnError: { type: 'boolean' },
        onSuccess: {
          type: 'array',
          items: { $ref: '#/definitions/actionStep' },
        },
        onError: {
          type: 'array',
          items: { $ref: '#/definitions/actionStep' },
        },
      },
      additionalProperties: false,
    },
  },
} as const;

export function getActionPipelineJsonSchema() {
  return ACTION_PIPELINE_JSON_SCHEMA_V1;
}

/**
 * Standard JSON Schema Draft-07 representation of Form Config
 * Aligned 1:1 with TypeScript FormConfig type definition.
 */
export const FORM_CONFIG_JSON_SCHEMA_V1 = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://schema.stora.page/v1/form-config.json',
  title: 'StoraFormConfig',
  description: 'Form container configuration and behavior definition for KUBUILD',
  type: 'object',
  required: ['formId'],
  additionalProperties: false,
  properties: {
    formId: {
      type: 'string',
      minLength: 1,
      description: 'Unique identifier for the form boundary',
    },
    resetOnSubmit: {
      type: 'boolean',
      default: false,
      description: 'Whether to reset form field values after successful submission',
    },
    scrollToFirstError: {
      type: 'boolean',
      default: true,
      description: 'Auto-scroll viewport to the first invalid input on validation failure',
    },
    validateOn: {
      type: 'string',
      enum: ['blur', 'change', 'submit'],
      default: 'blur',
      description: 'Default trigger event for field validation evaluation',
    },
    initialValues: {
      type: 'object',
      description: 'Initial state values populated in form fields',
    },
  },
} as const;

export function getFormConfigJsonSchema() {
  return FORM_CONFIG_JSON_SCHEMA_V1;
}

/**
 * Standard JSON Schema Draft-07 representation of Form Field Binding
 * Aligned 1:1 with TypeScript FormFieldBinding type definition.
 */
export const FORM_FIELD_BINDING_JSON_SCHEMA_V1 = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://schema.stora.page/v1/form-field-binding.json',
  title: 'StoraFormFieldBinding',
  description: 'Form field binding definition connecting input elements to form state runtime',
  type: 'object',
  required: ['name'],
  additionalProperties: false,
  properties: {
    name: {
      type: 'string',
      minLength: 1,
      description: 'Field state property key',
    },
    label: {
      type: 'string',
      description: 'Display label for the field',
    },
    defaultValue: {
      description: 'Initial default value if not overridden by form initialValues',
    },
    rules: {
      type: 'array',
      items: { $ref: '#/definitions/validationRule' },
      default: [],
      description: 'Validation rules applied to the field value',
    },
    validateOn: {
      type: 'string',
      enum: ['blur', 'change', 'submit'],
      default: 'blur',
      description: 'Field-specific validation trigger timing',
    },
    transform: {
      type: 'string',
      enum: ['trim', 'lowercase', 'uppercase', 'number'],
      description: 'Value transformation applied prior to validation and state storage',
    },
    disabled: {
      type: 'boolean',
      description: 'Whether the field is disabled',
    },
    required: {
      type: 'boolean',
      description: 'Whether the field is required (shorthand rule)',
    },
  },
  definitions: {
    validationRule: {
      type: 'object',
      required: ['type', 'message'],
      properties: {
        type: {
          type: 'string',
          enum: [
            'required',
            'email',
            'url',
            'min_length',
            'max_length',
            'numeric_min',
            'numeric_max',
            'pattern',
            'match_field',
            'custom_regex',
          ],
        },
        value: {},
        message: {
          type: 'string',
          minLength: 1,
        },
      },
      additionalProperties: false,
    },
  },
} as const;

export function getFormFieldBindingJsonSchema() {
  return FORM_FIELD_BINDING_JSON_SCHEMA_V1;
}

/* ------------------------------------------------------------------------------------------
 * Tracking relay protocol v1 (browser -> host server).
 * Generated from the Zod schemas so they never drift. Publish these to non-JS backends
 * (PHP, Go, Python, ...) so they can implement a compatible relay endpoint.
 * ---------------------------------------------------------------------------------------- */

type JsonSchemaObject = Record<string, unknown>;

function toDraft7(schema: z.ZodType, id: string, title: string, io: 'input' | 'output'): JsonSchemaObject {
  return {
    ...(z.toJSONSchema(schema, { target: 'draft-7', io }) as JsonSchemaObject),
    $id: id,
    title,
  };
}

let trackingRelayRequestJsonSchema: JsonSchemaObject | undefined;
let trackingRelayResponseJsonSchema: JsonSchemaObject | undefined;
let trackingProviderSecretsJsonSchema: JsonSchemaObject | undefined;

/** JSON Schema (Draft-07) of the body POSTed to a tracking relay (`TrackingRelayRequestSchema`). */
export function getTrackingRelayRequestJsonSchema(): JsonSchemaObject {
  trackingRelayRequestJsonSchema ??= toDraft7(
    TrackingRelayRequestSchema,
    'https://schema.stora.page/v1/tracking-relay-request.json',
    'StoraTrackingRelayRequest',
    'input',
  );
  return trackingRelayRequestJsonSchema;
}

/** JSON Schema (Draft-07) of the JSON a tracking relay responds with (`TrackingRelayResponseSchema`). */
export function getTrackingRelayResponseJsonSchema(): JsonSchemaObject {
  trackingRelayResponseJsonSchema ??= toDraft7(
    TrackingRelayResponseSchema,
    'https://schema.stora.page/v1/tracking-relay-response.json',
    'StoraTrackingRelayResponse',
    'output',
  );
  return trackingRelayResponseJsonSchema;
}

/**
 * JSON Schema (Draft-07) of host-side provider secrets, keyed by provider. Useful for hosts
 * validating their secret store. Never embedded in a document.
 */
export function getTrackingProviderSecretsJsonSchema(): JsonSchemaObject {
  trackingProviderSecretsJsonSchema ??= toDraft7(
    z.object({
      meta: MetaTrackingSecretsSchema.optional(),
      google: GoogleTrackingSecretsSchema.optional(),
      tiktok: TikTokTrackingSecretsSchema.optional(),
      custom: CustomTrackingSecretsSchema.optional(),
    }),
    'https://schema.stora.page/v1/tracking-provider-secrets.json',
    'StoraTrackingProviderSecrets',
    'input',
  );
  return trackingProviderSecretsJsonSchema;
}


