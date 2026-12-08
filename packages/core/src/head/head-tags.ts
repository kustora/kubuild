// Dependency-free on purpose (type-only imports): also published as `@kubuild/core/head` so a
// host's SSR/prerender step can build `<head>` tags without pulling in zod.
import type { PageDocument, SeoMetadata } from '@kubuild/schema';

/**
 * SEO & social `<head>` tags for a document (STORA-664).
 *
 * `buildHeadTags` is pure and synchronous. Asset references in `metadata.seo` (`ogImage`,
 * `favicon`) are never written raw: the host lists them with `collectHeadAssetRefs`,
 * resolves them (its `AssetProvider.resolve` may be async) and passes the URLs back in
 * `resolvedAssets`.
 */

export interface HeadTag {
  tag: 'title' | 'meta' | 'link';
  /** Attribute values, unescaped. */
  attributes: Readonly<Record<string, string>>;
  /** Text content, unescaped (only for `title`). */
  content?: string;
}

export interface HeadTagDiagnostic {
  code: 'HEAD_ASSET_UNRESOLVED' | 'HEAD_IMAGE_NOT_ABSOLUTE' | 'HEAD_URL_UNSAFE';
  /** The `metadata.seo` field the tag would have come from. */
  field: 'ogImage' | 'favicon' | 'canonicalUrl';
  message: string;
}

export interface BuildHeadTagsOptions {
  /**
   * URLs for asset references, keyed by what `collectHeadAssetRefs` returned: the asset id
   * of an `{ type: 'asset' }` reference, or the full `asset:` URI string.
   */
  resolvedAssets?: Readonly<Record<string, string>>;
  /**
   * Absolute http(s) URL relative image URLs are resolved against. `og:image` /
   * `twitter:image` must be absolute, so without it a relative image is left out.
   */
  baseUrl?: string;
  /** Host fallbacks, used for any field the document leaves empty. */
  defaults?: Partial<SeoMetadata>;
}

export interface HeadTagsResult {
  tags: HeadTag[];
  /** The tags as HTML, one per line, every value escaped. */
  html: string;
  /** `metadata.seo.locale` (or `defaults.locale`), for `<html lang>`. */
  lang?: string;
  diagnostics: HeadTagDiagnostic[];
}

type ImageField = 'ogImage' | 'favicon';
const IMAGE_FIELDS: readonly ImageField[] = ['ogImage', 'favicon'];

interface AssetRefLike {
  type: 'asset';
  assetId: string;
  fallbackUrl?: string;
}

function isAssetRef(value: unknown): value is AssetRefLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === 'asset' &&
    typeof (value as { assetId?: unknown }).assetId === 'string' &&
    (value as { assetId: string }).assetId.length > 0
  );
}

const ASSET_URI = /^asset:/i;
const HTTP_URL = /^https?:\/\//i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

function isHttpUrl(value: string): boolean {
  if (!HTTP_URL.test(value)) return false;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** A relative reference (`/x.png`, `assets/x.png`, `//cdn/x.png` is excluded) — no scheme. */
function isRelativeUrl(value: string): boolean {
  return (
    value.length > 0 &&
    !HAS_SCHEME.test(value) &&
    !value.startsWith('//') &&
    !/[\s"'<>\\]/.test(value)
  );
}

function seoOf(doc: PageDocument, defaults?: Partial<SeoMetadata>): Partial<SeoMetadata> {
  const own = (doc.metadata?.seo ?? {}) as Partial<SeoMetadata>;
  const merged: Record<string, unknown> = { ...(defaults ?? {}) };
  for (const [key, value] of Object.entries(own)) {
    if (value !== undefined && value !== '') merged[key] = value;
  }
  return merged as Partial<SeoMetadata>;
}

/**
 * The asset ids and `asset:` URIs in `metadata.seo` (and `defaults`) that need a URL before
 * `buildHeadTags` can write their tags. Pass the resolved URLs as `resolvedAssets`, keyed by
 * these exact strings.
 */
export function collectHeadAssetRefs(doc: PageDocument, defaults?: Partial<SeoMetadata>): string[] {
  const seo = seoOf(doc, defaults);
  const keys = new Set<string>();
  for (const field of IMAGE_FIELDS) {
    const value: unknown = seo[field];
    if (isAssetRef(value)) keys.add(value.assetId);
    else if (typeof value === 'string' && ASSET_URI.test(value.trim())) keys.add(value.trim());
  }
  return [...keys];
}

export function escapeHeadValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Serializes tags from `buildHeadTags` (or the host's own) to escaped HTML. */
export function renderHeadTags(tags: readonly HeadTag[], indent = ''): string {
  return tags
    .map((tag) => {
      const attrs = Object.entries(tag.attributes)
        .map(([name, value]) => ` ${name}="${escapeHeadValue(value)}"`)
        .join('');
      if (tag.tag === 'title')
        return `${indent}<title>${escapeHeadValue(tag.content ?? '')}</title>`;
      return `${indent}<${tag.tag}${attrs}>`;
    })
    .join('\n');
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function buildHeadTags(
  doc: PageDocument,
  options: BuildHeadTagsOptions = {},
): HeadTagsResult {
  const seo = seoOf(doc, options.defaults);
  const diagnostics: HeadTagDiagnostic[] = [];
  const tags: HeadTag[] = [];
  const baseUrl = options.baseUrl && isHttpUrl(options.baseUrl) ? options.baseUrl : undefined;

  const title = text(doc.metadata?.title);
  const description = text(doc.metadata?.description);
  const author = text(doc.metadata?.author);
  const ogTitle = text(seo.ogTitle) ?? title;
  const ogDescription = text(seo.ogDescription) ?? description;

  /** Absolute URL for `og:image`-style tags, or undefined (with a diagnostic). */
  const toAbsolute = (url: string, field: ImageField): string | undefined => {
    if (isHttpUrl(url)) return url;
    if (isRelativeUrl(url) && baseUrl) return new URL(url, baseUrl).toString();
    diagnostics.push(
      isRelativeUrl(url)
        ? {
            code: 'HEAD_IMAGE_NOT_ABSOLUTE',
            field,
            message: `metadata.seo.${field} resolved to "${url}", which is relative; pass baseUrl to make it absolute.`,
          }
        : {
            code: 'HEAD_URL_UNSAFE',
            field,
            message: `metadata.seo.${field} resolved to an unsupported URL.`,
          },
    );
    return undefined;
  };

  /** URL an image field points at after asset resolution (not yet absolutized). */
  const imageUrl = (field: ImageField): string | undefined => {
    const value: unknown = seo[field];
    if (isAssetRef(value)) {
      const resolved = options.resolvedAssets?.[value.assetId] ?? value.fallbackUrl;
      if (resolved) return resolved;
      diagnostics.push({
        code: 'HEAD_ASSET_UNRESOLVED',
        field,
        message: `Asset "${value.assetId}" in metadata.seo.${field} was not in resolvedAssets; the tag was left out.`,
      });
      return undefined;
    }
    const raw = text(value);
    if (!raw) return undefined;
    if (ASSET_URI.test(raw)) {
      const resolved = options.resolvedAssets?.[raw];
      if (resolved) return resolved;
      diagnostics.push({
        code: 'HEAD_ASSET_UNRESOLVED',
        field,
        message: `"${raw}" in metadata.seo.${field} was not in resolvedAssets; the tag was left out.`,
      });
      return undefined;
    }
    return raw;
  };

  if (title) tags.push({ tag: 'title', attributes: {}, content: title });
  if (description)
    tags.push({ tag: 'meta', attributes: { name: 'description', content: description } });
  if (author) tags.push({ tag: 'meta', attributes: { name: 'author', content: author } });
  if (seo.noindex === true)
    tags.push({ tag: 'meta', attributes: { name: 'robots', content: 'noindex' } });

  const canonicalRaw = text(seo.canonicalUrl);
  let canonical: string | undefined;
  if (canonicalRaw) {
    if (isHttpUrl(canonicalRaw)) {
      canonical = canonicalRaw;
      tags.push({ tag: 'link', attributes: { rel: 'canonical', href: canonical } });
    } else {
      diagnostics.push({
        code: 'HEAD_URL_UNSAFE',
        field: 'canonicalUrl',
        message: 'metadata.seo.canonicalUrl is not an absolute http(s) URL; the tag was left out.',
      });
    }
  }

  const faviconUrl = imageUrl('favicon');
  if (faviconUrl) {
    if (isHttpUrl(faviconUrl) || isRelativeUrl(faviconUrl)) {
      tags.push({ tag: 'link', attributes: { rel: 'icon', href: faviconUrl } });
    } else {
      diagnostics.push({
        code: 'HEAD_URL_UNSAFE',
        field: 'favicon',
        message: 'metadata.seo.favicon resolved to an unsupported URL.',
      });
    }
  }

  const ogImageUrl = imageUrl('ogImage');
  const ogImage = ogImageUrl ? toAbsolute(ogImageUrl, 'ogImage') : undefined;
  const locale = text(seo.locale);

  const og: Array<[string, string | undefined]> = [
    ['og:title', ogTitle],
    ['og:description', ogDescription],
    ['og:image', ogImage],
    ['og:url', canonical],
    ['og:locale', locale?.replace(/-/g, '_')],
  ];
  const ogTags = og.filter((entry): entry is [string, string] => entry[1] !== undefined);
  if (ogTags.length > 0) {
    tags.push({ tag: 'meta', attributes: { property: 'og:type', content: 'website' } });
    for (const [property, content] of ogTags)
      tags.push({ tag: 'meta', attributes: { property, content } });
  }

  const twitter: Array<[string, string | undefined]> = [
    [
      'twitter:card',
      seo.twitterCard ??
        (ogImage ? 'summary_large_image' : ogTags.length > 0 ? 'summary' : undefined),
    ],
    ['twitter:title', ogTitle],
    ['twitter:description', ogDescription],
    ['twitter:image', ogImage],
  ];
  for (const [name, content] of twitter) {
    if (content !== undefined) tags.push({ tag: 'meta', attributes: { name, content } });
  }

  return { tags, html: renderHeadTags(tags), lang: locale, diagnostics };
}
