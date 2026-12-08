import { describe, it, expect } from 'vitest';
import { createBlankDocument } from '@kubuild/core';
import type { HeadTagDiagnostic } from '@kubuild/core';
import { generateStandaloneHtml } from '../src/code-generator';

describe('generateStandaloneHtml SEO head (STORA-664)', () => {
  it('writes og/twitter/canonical tags from metadata.seo and uses seo.locale for <html lang>', () => {
    const doc = createBlankDocument('Serum Glow');
    doc.metadata = {
      ...doc.metadata!,
      description: 'Kulit cerah',
      seo: {
        ogImage: { type: 'asset', assetId: 'og-1' },
        canonicalUrl: 'https://toko.example.com/serum',
        locale: 'ms-MY',
      },
    };
    const html = generateStandaloneHtml(doc, {
      head: { resolvedAssets: { 'og-1': 'https://cdn.example.com/og.jpg' } },
    });
    expect(html).toContain('<html lang="ms-MY">');
    expect(html).toContain('<title>Serum Glow</title>');
    expect(html).toContain('<meta property="og:title" content="Serum Glow">');
    expect(html).toContain('<meta property="og:image" content="https://cdn.example.com/og.jpg">');
    expect(html).toContain('<link rel="canonical" href="https://toko.example.com/serum">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
  });

  it('lets an explicit lang win and escapes it', () => {
    const doc = createBlankDocument('Page');
    doc.metadata = { ...doc.metadata!, seo: { locale: 'id-ID' } };
    expect(generateStandaloneHtml(doc, { lang: 'en"><x' })).toContain(
      '<html lang="en&quot;&gt;&lt;x">',
    );
  });

  it('keeps the "KUBUILD Page" title fallback and reports left-out tags', () => {
    const doc = createBlankDocument('Page');
    doc.metadata = { ...doc.metadata!, title: ' ', seo: { ogImage: 'asset://og' } };
    const diagnostics: HeadTagDiagnostic[] = [];
    const html = generateStandaloneHtml(doc, {
      onHeadDiagnostics: (list) => diagnostics.push(...list),
    });
    expect(html).toContain('<title>KUBUILD Page</title>');
    expect(html).not.toContain('asset:');
    expect(diagnostics.map((d) => d.code)).toEqual(['HEAD_ASSET_UNRESOLVED']);
  });
});
