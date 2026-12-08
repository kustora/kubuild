import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CURRENT_SCHEMA_VERSION,
  PageDocumentSchema,
  type PageDocument,
  type SeoMetadata,
} from '@kubuild/schema';
import {
  buildHeadTags,
  collectHeadAssetRefs,
  collectDocumentAssetReferences,
  remapDocumentAssetReferences,
  migrateDocument,
  exportPackage,
  importPackage,
  type AssetProvider,
} from '../src';

function doc(
  seo?: SeoMetadata,
  overrides: Partial<NonNullable<PageDocument['metadata']>> = {},
): PageDocument {
  return {
    schema: 'stora.page',
    version: CURRENT_SCHEMA_VERSION,
    metadata: {
      title: 'Serum Glow',
      description: 'Kulit cerah dalam 7 hari.',
      author: '',
      tags: [],
      category: 'general',
      version: '1.0.0',
      ...overrides,
      ...(seo ? { seo } : {}),
    },
    document: { id: 'root', type: 'page', props: {}, styles: {}, children: [] },
  };
}

const metaContent = (html: string, key: string): string | undefined =>
  new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)">`).exec(html)?.[1];

describe('schema 1.5.0: metadata.seo (STORA-663)', () => {
  it('is the current version and migrates 1.4.0 documents by bumping the version only', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe('1.5.0');
    const legacy = { ...doc(), version: '1.4.0' };
    const result = migrateDocument(legacy);
    expect(result.success).toBe(true);
    expect(result.diagnostic.migrationPath).toEqual(['1.4.0', '1.5.0']);
    expect(result.document?.version).toBe('1.5.0');
    expect(result.document?.metadata).toEqual(legacy.metadata);
    expect(result.document?.document).toEqual(legacy.document);
  });

  it('accepts http(s) URLs, asset: URIs and asset references', () => {
    const parsed = PageDocumentSchema.safeParse(
      doc({
        ogTitle: 'Glow',
        ogImage: { type: 'asset', assetId: 'og-1', mimeType: 'image/jpeg' },
        favicon: 'asset://favicon-1',
        canonicalUrl: 'https://toko.example.com/serum',
        noindex: false,
        locale: 'id-ID',
        twitterCard: 'summary_large_image',
      }),
    );
    expect(parsed.success).toBe(true);
    expect(
      PageDocumentSchema.safeParse(doc({ ogImage: 'http://cdn.example.com/a.jpg' })).success,
    ).toBe(true);
  });

  it.each([
    ['canonicalUrl', 'javascript:alert(1)'],
    ['canonicalUrl', 'data:text/html,<script>alert(1)</script>'],
    ['canonicalUrl', '/relative/path'],
    ['canonicalUrl', 'ftp://example.com/file'],
    ['ogImage', 'javascript:alert(1)'],
    ['ogImage', 'data:image/png;base64,AAAA'],
    ['ogImage', 'blob:https://example.com/123'],
    ['favicon', 'vbscript:msgbox'],
    ['locale', 'not a locale'],
  ])('rejects seo.%s = %s', (field, value) => {
    expect(PageDocumentSchema.safeParse(doc({ [field]: value } as SeoMetadata)).success).toBe(
      false,
    );
  });
});

describe('SEO assets in .stora export/import', () => {
  it('collectDocumentAssetReferences includes metadata.seo images', () => {
    const d = doc({
      ogImage: { type: 'asset', assetId: 'og-1' },
      favicon: 'https://cdn.example.com/f.ico',
    });
    const refs = collectDocumentAssetReferences(d);
    expect(refs).toEqual([
      {
        assetId: 'og-1',
        reference: {
          type: 'asset',
          assetId: 'og-1',
          filename: undefined,
          mimeType: undefined,
          fallbackUrl: undefined,
        },
        nodeId: 'root',
        propPath: '/metadata/seo/ogImage',
      },
    ]);
  });

  it('remapDocumentAssetReferences renames seo asset ids', () => {
    const d = doc({
      ogImage: { type: 'asset', assetId: 'og-1' },
      favicon: { type: 'asset', assetId: 'fav-1' },
    });
    remapDocumentAssetReferences(d, { 'og-1': 'og-1_imported' });
    expect(d.metadata?.seo?.ogImage).toEqual({ type: 'asset', assetId: 'og-1_imported' });
    expect(d.metadata?.seo?.favicon).toEqual({ type: 'asset', assetId: 'fav-1' });
  });

  it('packages the og:image asset and remaps it when the import renames it', async () => {
    const d = doc({
      ogTitle: 'Glow',
      ogImage: { type: 'asset', assetId: 'og-1', filename: 'og.png', mimeType: 'image/png' },
    });
    const exported = await exportPackage(d, {
      assets: { 'og-1': new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    });
    if (!exported.success) throw new Error(exported.diagnosticMessage);
    expect(exported.manifest.assets?.map((a) => a.id)).toEqual(['og-1']);

    const assetProvider: AssetProvider = {
      resolve: (id) => `https://cdn.example.com/${id}`,
      upload: async (file, meta) => {
        const id = String(meta?.assetId ?? 'x');
        return { id, url: `https://cdn.example.com/${id}`, mimeType: file.type };
      },
    };
    const imported = await importPackage(exported.archive, {
      existingAssetIds: ['og-1'],
      assetCollisionStrategy: 'rename',
      assetProvider,
    });
    if (!imported.success) throw new Error(JSON.stringify(imported.errors));
    expect(imported.renamedAssets).toEqual({ 'og-1': 'og-1_imported' });
    expect(imported.document.metadata?.seo?.ogImage).toMatchObject({
      type: 'asset',
      assetId: 'og-1_imported',
    });
    expect(imported.document.metadata?.seo?.ogTitle).toBe('Glow');
  });
});

describe('buildHeadTags (STORA-664)', () => {
  it('writes title, description and og/twitter tags with fallbacks from title/description', () => {
    const { html, tags, diagnostics } = buildHeadTags(doc());
    expect(html).toContain('<title>Serum Glow</title>');
    expect(metaContent(html, 'description')).toBe('Kulit cerah dalam 7 hari.');
    expect(metaContent(html, 'og:type')).toBe('website');
    expect(metaContent(html, 'og:title')).toBe('Serum Glow');
    expect(metaContent(html, 'og:description')).toBe('Kulit cerah dalam 7 hari.');
    expect(metaContent(html, 'twitter:card')).toBe('summary');
    expect(metaContent(html, 'twitter:title')).toBe('Serum Glow');
    // Empty fields write no tag at all.
    expect(html).not.toContain('author');
    expect(html).not.toContain('og:image');
    expect(html).not.toContain('canonical');
    expect(html).not.toContain('robots');
    expect(tags[0]).toEqual({ tag: 'title', attributes: {}, content: 'Serum Glow' });
    expect(diagnostics).toEqual([]);
  });

  it('writes every seo field when set', () => {
    const { html, lang } = buildHeadTags(
      doc({
        ogTitle: 'Glow untuk WA',
        ogDescription: 'Promo minggu ini',
        ogImage: 'https://cdn.example.com/og.jpg',
        canonicalUrl: 'https://toko.example.com/serum',
        noindex: true,
        favicon: 'https://cdn.example.com/favicon.ico',
        locale: 'ms-MY',
        twitterCard: 'summary',
      }),
    );
    expect(metaContent(html, 'og:title')).toBe('Glow untuk WA');
    expect(metaContent(html, 'og:description')).toBe('Promo minggu ini');
    expect(metaContent(html, 'og:image')).toBe('https://cdn.example.com/og.jpg');
    expect(metaContent(html, 'og:url')).toBe('https://toko.example.com/serum');
    expect(metaContent(html, 'og:locale')).toBe('ms_MY');
    expect(metaContent(html, 'robots')).toBe('noindex');
    expect(metaContent(html, 'twitter:card')).toBe('summary');
    expect(metaContent(html, 'twitter:image')).toBe('https://cdn.example.com/og.jpg');
    expect(html).toContain('<link rel="canonical" href="https://toko.example.com/serum">');
    expect(html).toContain('<link rel="icon" href="https://cdn.example.com/favicon.ico">');
    // The plain <title> keeps the page title; og:title is the social override.
    expect(html).toContain('<title>Serum Glow</title>');
    expect(lang).toBe('ms-MY');
  });

  it('defaults twitter:card to summary_large_image when there is an og:image', () => {
    const { html } = buildHeadTags(doc({ ogImage: 'https://cdn.example.com/og.jpg' }));
    expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
  });

  it('resolves asset references and asset: URIs only through resolvedAssets', () => {
    const d = doc({ ogImage: { type: 'asset', assetId: 'og-1' }, favicon: 'asset://fav-1' });
    expect(collectHeadAssetRefs(d)).toEqual(['og-1', 'asset://fav-1']);

    const resolved = buildHeadTags(d, {
      resolvedAssets: {
        'og-1': 'https://cdn.example.com/og-1.jpg',
        'asset://fav-1': '/favicon.ico',
      },
    });
    expect(metaContent(resolved.html, 'og:image')).toBe('https://cdn.example.com/og-1.jpg');
    expect(resolved.html).toContain('<link rel="icon" href="/favicon.ico">');
    expect(resolved.diagnostics).toEqual([]);

    const unresolved = buildHeadTags(d);
    expect(unresolved.html).not.toContain('og:image');
    expect(unresolved.html).not.toContain('rel="icon"');
    expect(unresolved.html).not.toContain('og-1');
    expect(unresolved.html).not.toContain('asset:');
    expect(unresolved.diagnostics.map((x) => [x.code, x.field])).toEqual([
      ['HEAD_ASSET_UNRESOLVED', 'favicon'],
      ['HEAD_ASSET_UNRESOLVED', 'ogImage'],
    ]);
  });

  it("uses an asset reference's fallbackUrl when it was not resolved", () => {
    const { html } = buildHeadTags(
      doc({
        ogImage: {
          type: 'asset',
          assetId: 'og-1',
          fallbackUrl: 'https://cdn.example.com/fallback.jpg',
        },
      }),
    );
    expect(metaContent(html, 'og:image')).toBe('https://cdn.example.com/fallback.jpg');
  });

  it('makes a relative og:image absolute with baseUrl, and leaves it out without one', () => {
    const d = doc({ ogImage: { type: 'asset', assetId: 'og-1' } });
    const resolvedAssets = { 'og-1': 'assets/og.jpg' };
    expect(
      metaContent(
        buildHeadTags(d, { resolvedAssets, baseUrl: 'https://toko.example.com/serum/' }).html,
        'og:image',
      ),
    ).toBe('https://toko.example.com/serum/assets/og.jpg');

    const withoutBase = buildHeadTags(d, { resolvedAssets });
    expect(withoutBase.html).not.toContain('og:image');
    expect(withoutBase.diagnostics).toEqual([
      expect.objectContaining({ code: 'HEAD_IMAGE_NOT_ABSOLUTE', field: 'ogImage' }),
    ]);
  });

  it('never writes an unsafe resolved URL', () => {
    const { html, diagnostics } = buildHeadTags(
      doc({ ogImage: 'asset://og', favicon: 'asset://fav' }),
      {
        resolvedAssets: { 'asset://og': 'javascript:alert(1)', 'asset://fav': 'data:text/html,x' },
        baseUrl: 'https://toko.example.com/',
      },
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:');
    expect(diagnostics.map((x) => x.code)).toEqual(['HEAD_URL_UNSAFE', 'HEAD_URL_UNSAFE']);
  });

  it('escapes every value', () => {
    const evil = '"><script>alert(1)</script>';
    const { html } = buildHeadTags(
      doc(
        { ogTitle: evil, ogDescription: `x' onload='y` },
        { title: `</title><script>x</script>`, description: evil },
      ),
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('"><');
    expect(html).not.toContain("' onload='");
    expect(html).toContain('<title>&lt;/title&gt;&lt;script&gt;x&lt;/script&gt;</title>');
    expect(metaContent(html, 'og:title')).toBe('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('fills empty fields from host defaults, the document winning', () => {
    const { html } = buildHeadTags(doc({ ogTitle: 'Own title' }), {
      defaults: {
        ogTitle: 'Default title',
        canonicalUrl: 'https://toko.example.com/',
        locale: 'id-ID',
      },
    });
    expect(metaContent(html, 'og:title')).toBe('Own title');
    expect(metaContent(html, 'og:url')).toBe('https://toko.example.com/');
    expect(metaContent(html, 'og:locale')).toBe('id_ID');
  });

  it('stays dependency-free (type-only imports) for @kubuild/core/head', () => {
    const source = readFileSync(new URL('../src/head/head-tags.ts', import.meta.url), 'utf8');
    const runtimeImports = source
      .split('\n')
      .filter((line) => /^import\s/.test(line) && !/^import type\s/.test(line));
    expect(runtimeImports).toEqual([]);
  });
});
