---
'@kubuild/schema': minor
'@kubuild/core': minor
'@kubuild/renderer': minor
'@kubuild/editor': minor
---

Add SEO & social metadata and head tags (STORA-663, STORA-664). Schema `1.5.0` adds optional `metadata.seo` (`ogTitle`, `ogDescription`, `ogImage`, `canonicalUrl`, `noindex`, `favicon`, `locale`, `twitterCard`); URLs must be absolute http(s), images may also be an `asset:` URI or asset reference, and `migrateDocument` brings 1.4.0 documents forward unchanged. SEO images are packaged by `.stora` export, remapped on import renames, and copied by the static-site export. New dependency-free `@kubuild/core/head` exports `buildHeadTags`, `collectHeadAssetRefs` and `renderHeadTags`; `generateStandaloneHtml` now writes its head with them, takes `head`/`onHeadDiagnostics` options and uses `seo.locale` for `<html lang>` when `lang` is not given.
