# KUBUILD — Tasks & Jira Epics: Integrasi Gurita+ (halaman jualan + checkout)

**Product:** KUBUILD
**Codename:** BUILDER-01
**Document Type:** Sprint & Backlog Tasks (Jira Format)
**Feature Focus:** SEO & SSR halaman publik, kontrol inspector dari host (product picker), tracking dari komponen kustom, embedding editor di host Vite + Tailwind v4, akurasi docs
**Key Convention:** `STORA-663` s/d `STORA-681`
**Status:** Berjalan — STORA-663, STORA-664, STORA-668, STORA-665, STORA-670, STORA-676, STORA-677 Done, sisanya To Do
**Sumber:** Rencana integrasi KUBUILD `0.13.0` sebagai page builder Gurita+ (host: NestJS + React/Vite SPA `plus-web`, Tailwind v4, halaman publik di-prerender saat terbit), 2026-12-02. Klaim file:line mengacu ke `main` @ `7ff8b0f`.

---

## Latar Belakang

Gurita+ (add-on Gurita Market, ID + MY) memakai KUBUILD untuk halaman jualan dengan blok checkout milik host. Hasil pemeriksaan source:

- **Sudah cukup, tidak perlu diubah:** editor `onSave`/`autosave`/`onDirtyChange`, `blocks`/`templates` dari host, `assetProvider`, `variableCatalog`, form + pipeline + `onFormSubmit`, tracking multi-pixel + relay CAPI, komponen konversi (countdown, accordion, tabs, carousel, rating), `translations` untuk locale kustom, zod v4 (sama dengan backend host), React `>=18`.
- **Celah yang memblokir Gurita+:**
  1. Blok kustom tidak bisa punya kontrol inspector dari host. `ComponentFieldDefinition.type` (`propFields`) hanya `'string' | 'textarea' | 'number' | 'boolean' | 'select' | 'color' | 'image' | 'action' | 'json' | 'datetime'` (`packages/components/src/registry.ts:8`), jadi tidak bisa "pilih produk dari katalog".
  2. Metadata dokumen tidak punya field SEO/social (`packages/schema/src/document.ts:362-373`). `generateStandaloneHtml` hanya menulis `title`, `description`, `author` (`packages/renderer/src/code-generator.ts:661-681`). Padahal halaman jualan disebar lewat WhatsApp/FB/iklan, jadi butuh `og:*`.
  3. Belum ada jaminan hydration. Renderer sudah diuji `renderToString` (mis. `renderer/tests/responsive-css.test.tsx`), tapi tidak ada tes `hydrateRoot`. Host berencana prerender saat terbit lalu hydrate di browser.
  4. Komponen kustom tidak punya cara bersih untuk mengirim event tracking. `track_event` hanya berupa step pipeline (`packages/renderer/src/action-runners/tracking.ts:43`), sedangkan blok checkout perlu `InitiateCheckout`/`AddPaymentInfo`/`Purchase` dengan `event_id` yang sama dengan CAPI server.
  5. Renderer kustom tidak menerima `mode` dan tidak di-mount sebagai elemen React. `render-node-content.tsx:82-89` memanggil renderer fungsi langsung (`CustomRenderer({...})`) dengan props `node, document, props, styles, context, children, onClick` saja. Hook di dalam renderer kustom (`useState`, hook tracking) menempel ke hook `NodeRenderer` dan berjalan di dalam `try/catch`; urutan hook rusak bila definisi berganti antar render.
- **Celah sekunder:**
  - Ekspor statis diam-diam menurunkan kualitas komponen yang tak dikenal generator: countdown dan rating jadi `<div>` kosong, tabs dan carousel menampilkan semua panel, komponen kustom jadi `<div>` (`code-generator.ts:510` default case). `@kubuild/runtime-dom` hanya me-mount efek, belum form, action, atau komponen.
  - Editor memakai class khusus Tailwind v4 (`shadow-xs` ×82, `rounded-xs` ×11, `outline-hidden` ×1 di `packages/editor/src`) tanpa CSS prebuilt, jadi host wajib Tailwind v4 + `@source`. Ini tidak tertulis sebagai syarat.
  - Guide custom-components (`apps/docs/content/docs/guides/custom-components.mdx`) menjelaskan `KubuildPlugin`/`sidebarTabs`, padahal API itu belum ada di `packages/*`; baru ada di `docs/PRD_CUSTOM_COMPONENTS_PLUGINS.md`.
  - Belum ada locale `ms` bawaan (`packages/editor/src/i18n/locales/` hanya `en`, `id`).

### Arah render halaman publik yang dipakai host

**Prerender saat terbit + hydrate**, bukan ekspor HTML statis:

1. Saat seller klik Terbit, worker host menjalankan `renderToString(<KubuildRenderer mode="runtime" responsive="css" …/>)` dengan registry host (termasuk `custom.checkout`).
2. Host menulis `<head>` dari `buildHeadTags(doc)` (STORA-664), lalu menyimpan HTML ke storage/CDN.
3. Browser memuat bundle kecil (React + renderer + registry host) dan memanggil `hydrateRoot`.

Karena itu prioritas KUBUILD = SEO head + kontrak hydration. Kelengkapan ekspor statis cukup diberi diagnostik (STORA-667).

### Non-goals (tetap tanggung jawab host)

Model produk/varian, keranjang, order, pembayaran, ongkir, penyimpanan dokumen, multi-tenant/auth, A/B test, domain per toko.

## Ringkasan Epic & Alokasi Package

| Epic Key | Epic Name | Package Target | Jumlah Task |
| :--- | :--- | :--- | :--- |
| **EPIC-66** | Halaman Publik: SEO & SSR | `@kubuild/schema`, `@kubuild/core`, `@kubuild/renderer`, `@kubuild/editor` | 5 Tasks |
| **EPIC-67** | Blok Commerce dari Host | `@kubuild/components`, `@kubuild/editor`, `@kubuild/renderer` | 3 Tasks |
| **EPIC-68** | Embedding di Host (Vite + Tailwind v4, paket di-link) | `@kubuild/editor`, `docs/` | 3 Tasks |
| **EPIC-69** | Akurasi Dokumentasi | `apps/docs` | 1 Task |
| **EPIC-70** | Editor UX untuk Host (tema, kanvas, aksi di editor) | `@kubuild/editor`, `@kubuild/renderer` | 3 Tasks |
| **EPIC-71** | Interaksi tanpa kode (rumus, kalkulator, kuis, kode tersandbox) | `@kubuild/core`, `@kubuild/schema`, `@kubuild/components`, `@kubuild/renderer`, `@kubuild/editor` | 4 Tasks |

## Urutan Pengerjaan yang Disarankan

1. **STORA-668** (kontrol inspector dari host) — tanpa ini blok checkout tidak bisa dikonfigurasi di editor.
2. **STORA-663** → **STORA-664** — field SEO + `buildHeadTags`, dipakai prerender host.
3. **STORA-670** — mount renderer kustom sebagai elemen React + `mode`/`useRenderMode()`; prasyarat hook di komponen kustom dan hydration.
4. **STORA-665** — kontrak hydration; menentukan apakah arah "prerender + hydrate" aman.
5. **STORA-669** — hook tracking untuk blok kustom.
6. **STORA-666**, **STORA-672**, **STORA-673**, **STORA-674**, lalu **STORA-667**, **STORA-671**.

Rilis per gelombang lewat changeset. Host mengunci versi persis (`0.14.0`, bukan `^`).

---

# Epic 66 — Halaman Publik: SEO & SSR

### STORA-663
- **Epic:** Halaman Publik: SEO & SSR
- **Task Key:** STORA-663
- **Type:** Story
- **Summary:** Field SEO & social di `DocumentMetadata` + migrasi skema `1.5.0`
- **Description:** `DocumentMetadataSchema` (`packages/schema/src/document.ts:362`) hanya punya `title`, `description`, `author`, `tags`, `category`, `version`, `custom`, `tracking`. Tambah objek opsional `seo`:
  `{ ogTitle?, ogDescription?, ogImage? (string URL | asset ref seperti image src), canonicalUrl?, noindex?: boolean, favicon? (URL | asset ref), locale? (BCP 47, mis. "id-ID", "ms-MY"), twitterCard?: 'summary' | 'summary_large_image' }`.
  Semua opsional; turunan default dari `title`/`description` dilakukan di STORA-664, bukan disimpan.
- **Priority:** Highest
- **Status:** Done (2026-12-08). Catatan: `ogImage`/`favicon` juga menerima URI `asset:` (yang ditulis asset picker editor), bukan hanya URL http(s) + asset ref. JSON Schema mendapat definisi `seoMetadata`/`seoImageSource`. `collectDocumentAssetReferences(doc)` (core) = ref node + ref `metadata.seo`; `remapDocumentAssetReferences` ikut me-remap; ekspor static-site menyalin gambar SEO ke `assets/`.
- **Package:** `@kubuild/schema`, `@kubuild/core`
- **Dependencies:** None
- **Acceptance Criteria:**
  - `CURRENT_SCHEMA_VERSION` (sekarang `1.4.0`, `packages/schema/src/document.ts:8`) naik ke `1.5.0`; `migrateDocument` membawa dokumen `1.4.0` tanpa perubahan isi (hanya `version`).
  - URL (`canonicalUrl`, string `ogImage`/`favicon`) hanya menerima `http`/`https`; ditolak oleh validasi keamanan yang sama dengan URL navigasi.
  - `ogImage`/`favicon` sebagai asset ref ikut ter-relokasi oleh ekspor `.stora` dan static-site (sama seperti image src). Pemindaian aset saat ini berbasis props node, jadi `packages/core/src/io/exporter.ts` dan `importer.ts` perlu ikut memindai `metadata.seo`.
  - JSON Schema export + fixture + docs `stora-document` diperbarui.

### STORA-664
- **Epic:** Halaman Publik: SEO & SSR
- **Task Key:** STORA-664
- **Type:** Story
- **Summary:** `buildHeadTags(doc, options)` — tag `<head>` aman untuk SSR host & ekspor statis
- **Description:** Fungsi murni (tanpa React/DOM) yang mengembalikan string HTML `<head>` yang sudah di-escape: `<title>`, `description`, `og:title/description/image/url/type/locale`, `twitter:*`, `<link rel="canonical">`, favicon, `robots noindex`. Opsi: `{ resolvedAssets?: Record<assetRef, url>, baseUrl?, defaults?: Partial<seo> }` untuk me-resolve asset ref dan URL absolut (og:image wajib absolut). Fungsi tetap sync: `AssetProvider.resolve` bisa mengembalikan `Promise` (`packages/core/src/types/interfaces.ts:13`) sementara `generateStandaloneHtml` sync, jadi host me-resolve asset ref lebih dulu. Sediakan helper `collectHeadAssetRefs(doc)` agar host tahu ref mana yang perlu di-resolve. Juga kembalikan bentuk terstruktur (`HeadTag[]`) supaya host bisa memakai `generateMetadata` Next atau menulis head sendiri. Dipakai ulang oleh `generateStandaloneHtml`.
- **Priority:** Highest
- **Status:** Done (2026-12-08). Subpath `@kubuild/core/head` (`buildHeadTags`, `collectHeadAssetRefs`, `renderHeadTags`, tanpa zod; dicek `check-nodenext-consumer`). Kunci `resolvedAssets` = assetId atau URI `asset:` utuh. Asset ref yang tak ter-resolve memakai `fallbackUrl` bila ada, selain itu dilewati + diagnostik (`HEAD_ASSET_UNRESOLVED` / `HEAD_IMAGE_NOT_ABSOLUTE` / `HEAD_URL_UNSAFE`). `generateStandaloneHtml` menerima opsi `head` + `onHeadDiagnostics`. Guide: `apps/docs/.../guides/seo-head.mdx`.
- **Package:** `@kubuild/core` (subpath ringan tanpa zod, pola `@kubuild/core/effect-manifest`), `@kubuild/renderer`
- **Dependencies:** STORA-663
- **Acceptance Criteria:**
  - Fallback: `ogTitle ← title`, `ogDescription ← description`; tag kosong tidak ditulis.
  - Asset ref yang tidak ada di `resolvedAssets` dilewati (tag tidak ditulis) + diagnostik, bukan menulis ref mentah.
  - Semua nilai di-escape; tes injeksi (`"><script>`) lolos.
  - `generateStandaloneHtml` memakai fungsi ini dan memakai `seo.locale` untuk `<html lang>` bila opsi `lang` tidak diberikan.
  - Docs: contoh pemakaian di SSR host (string) dan Next (`generateMetadata`).

### STORA-665
- **Epic:** Halaman Publik: SEO & SSR
- **Task Key:** STORA-665
- **Type:** Story
- **Summary:** Kontrak SSR + hydration untuk `KubuildRenderer` (React 18 & 19)
- **Description:** Host prerender dengan `renderToString` lalu `hydrateRoot` di browser. Saat ini hanya `renderToString` yang dites; belum ada tes hydration. Tambah suite yang me-render setiap komponen bawaan (fixture registry-coverage) di server, lalu hydrate di jsdom, dan gagal bila ada peringatan mismatch. Perbaiki temuan (id non-deterministik, `Date.now()`/`Math.random()` di render awal, `typeof window` bercabang). Countdown sudah deterministik (`renderers/conversion/countdown.tsx:226-235`); jadikan polanya pedoman.
  CI belum punya matrix React: `.github/workflows/ci.yml` tidak punya matrix, dan devDependency hanya `react ^19.3.0`. Setup matrix (override `react`/`react-dom` ke 18 via pnpm per job) termasuk scope tiket ini.
- **Priority:** High
- **Status:** Done (2026-12-08). `renderer/tests/hydration.test.tsx`: semua tipe registry default (dibungkus parent sah, mis. table-cell → table-row → table), semua starter block, starter page, varian (countdown evergreen/fixed lewat/belum dengan hydrate 3 jam kemudian, tabs/accordion/carousel/rating non-default, style responsif + hover + animasi + tema, binding variabel, form) + kontrol harness + keamanan `<style>`. React 19 bersih dari awal; **React 18 menemukan 22 kegagalan**: server React 18 meng-escape teks `<style>` (`"` → `&quot;`) sehingga CSS responsif/state/animasi rusak sebelum hydrate dan hydration mengganti seluruh halaman. Fix: semua `<style>` lewat `dangerouslySetInnerHTML` + `escapeStyleElementContent` (`styleElementHtml`). Diverifikasi lokal dengan react@18.3.1 (663/663). CI: job baru `renderer-react-18`. Guide `apps/docs/.../guides/prerender-hydrate.mdx`. Catatan: dengan `@types/react@18`, `toast-container.tsx:85` gagal typecheck (tipe lucide, sudah ada sebelumnya) — CI React 18 hanya menjalankan tes.
- **Package:** `@kubuild/renderer`, CI
- **Dependencies:** STORA-670 (renderer kustom di-mount sebagai elemen React)
- **Acceptance Criteria:**
  - Job CI React 18 dan React 19 jalan untuk suite renderer.
  - Tes hydration hijau untuk semua tipe di registry default, dengan `responsive="css"`, di React 18 dan React 19 (matrix CI).
  - Komponen kustom contoh di tes ikut dihydrate (registry host).
  - Guide "Prerender + hydrate" di docs: urutan render server → simpan HTML → `hydrateRoot`, context yang harus identik di kedua sisi (variables, theme, registry), dan aturan komponen kustom agar hydration-safe.

### STORA-666
- **Epic:** Halaman Publik: SEO & SSR
- **Task Key:** STORA-666
- **Type:** Story
- **Summary:** Panel "Pengaturan Halaman → SEO & Social" di editor
- **Description:** UI untuk field STORA-663: judul/deskripsi social, gambar og (via `assetProvider` gallery/upload), canonical, noindex, favicon, locale. Pratinjau kartu link (gaya WhatsApp/FB) dari `buildHeadTags`.
- **Priority:** High
- **Status:** To Do
- **Package:** `@kubuild/editor`
- **Dependencies:** STORA-663, STORA-664
- **Acceptance Criteria:**
  - Perubahan lewat command (undo/redo jalan); `onChange`/`onSave` menerima dokumen dengan `metadata.seo`.
  - Host bisa mengunci field tertentu (mis. `canonicalUrl` diisi host) lewat `config`.
  - String UI ada di `en` dan `id`.

### STORA-667
- **Epic:** Halaman Publik: SEO & SSR
- **Task Key:** STORA-667
- **Type:** Bug
- **Summary:** Ekspor statis diam-diam menurunkan komponen yang tidak didukung generator
- **Description:** `renderNodeToHtml` jatuh ke `default` (`code-generator.ts:510`) untuk countdown, rating, tabs, carousel, accordion, dan komponen kustom. Hasilnya `<div>` kosong atau semua panel tampil tanpa peringatan. Form juga hanya jadi `<form action>` native tanpa pipeline.
- **Priority:** Medium
- **Status:** To Do
- **Package:** `@kubuild/renderer`
- **Dependencies:** None
- **Acceptance Criteria:**
  - Opsi `onUnsupported(nodes: { nodeId, type, reason }[])` di `generateStandaloneHtml`/static-site export; diagnostik juga muncul di ekspor dari editor.
  - Fallback statis yang masuk akal: countdown menampilkan durasi/target sebagai teks, rating sebagai bintang statis, tabs menampilkan panel pertama, carousel menampilkan slide pertama, accordion memakai `<details>`/`<summary>` native.
  - Docs ekspor statis menyebut batasannya: interaktivitas, form pipeline, dan komponen kustom butuh SSR + hydrate (STORA-665).

---

# Epic 67 — Blok Commerce dari Host

### STORA-668
- **Epic:** Blok Commerce dari Host
- **Task Key:** STORA-668
- **Type:** Story
- **Summary:** Prop field `type: 'custom'` — kontrol inspector disediakan host
- **Description:** Tambah tipe `'custom'` ke `ComponentFieldDefinition.type` (`packages/components/src/registry.ts:8`) dengan `control: string` (id kontrol, mis. `'productPicker'`). `@kubuild/components` tidak bergantung ke React, jadi komponen kontrol tidak disimpan di definisi. Host mendaftarkannya di editor: `<KubuildEditor customFieldControls={{ productPicker: ProductPicker }} />`, dengan tipe `React.ComponentType<CustomFieldControlProps>` dan `CustomFieldControlProps = { value, onChange(value), field, node, document, locale, readOnly }` di `@kubuild/editor`. Inspector merender komponen host di tempat field biasa. Nilai tetap JSON-serializable dan divalidasi `validateProps` milik definisi. Ini subset kecil dari "Custom Inspector Sectors & Controls" di `docs/TASKS_CUSTOM_COMPONENTS_PLUGINS.md`; kerjakan tanpa menunggu seluruh sistem plugin.
  Kasus host: `custom.checkout` dengan field `productIds` (picker yang mengambil katalog dari API host, bisa cari/paginasi), `variantMode`, `paymentMethods`.
- **Priority:** Highest
- **Status:** Done (2026-12-08). Catatan implementasi: `readOnly` tidak dimasukkan ke `CustomFieldControlProps` karena editor belum punya konsep field terkunci (menyusul bersama penguncian field di STORA-666). `onChange` mengembalikan `{ success, error? }`. Diagnostik baru `UNKNOWN_FIELD_CONTROL` / `FIELD_CONTROL_ERROR` (`FieldControlDiagnostic` di `@kubuild/core`). Contoh: `apps/stora-playground/src/checkout-demo.tsx`.
- **Package:** `@kubuild/components`, `@kubuild/editor`
- **Dependencies:** None
- **Acceptance Criteria:**
  - Definisi `propFields: [{ name: 'productIds', label: 'Produk', type: 'custom', control: 'productPicker' }]` + `customFieldControls={{ productPicker: ProductPicker }}` tampil dan berfungsi di inspector; perubahan lewat `UPDATE_PROPS` (undo/redo jalan).
  - Komponen kontrol hanya hidup di editor (tidak ikut dokumen, definisi, atau renderer); dokumen tetap portable. Id `control` yang tidak terdaftar di `customFieldControls` (atau definisi hilang) menampilkan nilai sebagai JSON read-only + diagnostik, bukan crash.
  - `@kubuild/components` tetap tanpa dependensi React.
  - Error di `control` ditangkap error boundary per-field.
  - Tes + contoh di playground (picker dummy dengan fetch tertunda).

### STORA-669
- **Epic:** Blok Commerce dari Host
- **Task Key:** STORA-669
- **Type:** Story
- **Summary:** Hook `useTrackEvent()` untuk komponen kustom
- **Description:** Komponen kustom butuh mengirim event standar (`InitiateCheckout`, `AddPaymentInfo`, `Purchase`) lewat jalur yang sama dengan step `track_event`: pixel browser + relay CAPI, `event_id` untuk deduplikasi, `userData` yang di-hash di relay. Sekarang satu-satunya jalan adalah pipeline `track_event` (`action-runners/tracking.ts:43`) atau `dispatchAction` ke handler host. Ekstrak inti runner menjadi fungsi bersama dan ekspos `const track = useTrackEvent(); await track({ eventName, params, userData?, eventId? })` yang mengembalikan `TrackEventResult` (termasuk `eventId` yang dipakai).
- **Priority:** High
- **Status:** To Do
- **Package:** `@kubuild/renderer`
- **Dependencies:** STORA-670 (hook butuh renderer kustom di-mount sebagai elemen React)
- **Acceptance Criteria:**
  - Perilaku identik dengan step `track_event`: master toggle, `inheritedPixels`, diagnostik `TRACKING_RELAY_NOT_CONFIGURED`.
  - `eventId` bisa diberikan host (mis. id order) supaya event browser dan server (dikirim host setelah order dibuat) terdeduplikasi.
  - Di mode editor hook tidak mengirim apa pun (no-op + diagnostik debug).
  - Tes untuk Meta/TikTok/GA4 + relay.

### STORA-670
- **Epic:** Blok Commerce dari Host
- **Task Key:** STORA-670
- **Type:** Story
- **Summary:** Renderer kustom di-mount sebagai elemen React + mode render (`useRenderMode()`)
- **Description:** Blok checkout di kanvas editor harus menampilkan pratinjau (data contoh, tombol non-aktif) tanpa fetch ke API publik atau submit. `mode` dialirkan di `NodeRenderer` (`renderer.tsx:205`, `:228`, `:339`, `:493`) dan masuk ke `renderNodeContent`, tapi **tidak** diteruskan ke renderer kustom: `render-node-content.tsx:82-102` hanya mengirim `node, document, props, styles, context, children, onClick`.
  Selain itu renderer fungsi dipanggil langsung sebagai fungsi (`CustomRenderer({...})`, baris 82), bukan lewat `createElement`, sehingga hook di dalamnya menempel ke hook `NodeRenderer` dan berada di dalam `try/catch`. Perbaiki keduanya:
  - Selalu mount renderer kustom sebagai `<CustomRenderer …/>` (error tetap ditangkap `ComponentErrorBoundary`).
  - Tambah prop `mode` ke renderer kustom dan ekspos hook `useRenderMode(): 'editor' | 'runtime'` lewat context publik.
- **Priority:** High
- **Status:** Done (2026-12-08). Renderer kustom selalu di-mount via `renderCustomComponentElement` (`packages/renderer/src/custom-component.tsx`) di dalam `RenderModeContext` + `Suspense`; prop `mode` + `useRenderMode()`; tipe `CustomRendererProps`/`CustomComponentRenderer` diekspor; `memo`/`forwardRef`/`lazy` kini didukung. Bug lama terbukti: node yang berganti antar renderer dengan jumlah hook beda membuat SELURUH halaman jadi kotak error — ada tes regresi. Perubahan perilaku: error saat `renderToString` → fallback `Suspense` (`data-kubuild-pending`) + render ulang di client, bukan markup error inline; build dev React menyisipkan pesan error di HTML, jadi prerender wajib `NODE_ENV=production`. Tes hydration dasar (komponen kustom ber-hook) sudah ada sebagai awal STORA-665.
- **Package:** `@kubuild/renderer`, `@kubuild/components`
- **Dependencies:** None
- **Acceptance Criteria:**
  - Renderer kustom yang memakai `useState`/`useEffect` tetap benar saat node di atasnya berganti tipe atau definisinya diganti (tes regresi urutan hook).
  - Error saat render komponen kustom tetap ditampilkan seperti sekarang (kotak error di editor, diagnostik di runtime).
  - Komponen kustom bisa membedakan editor vs runtime lewat prop `mode` atau `useRenderMode()` tanpa membaca context internal.
  - Tipe props renderer kustom diekspor publik (sekarang hanya cast inline di `render-node-content.tsx:71-79`).
  - Docs custom-components: pola "pratinjau di editor, data nyata di runtime".

---

# Epic 68 — Embedding di Host

### STORA-671
- **Epic:** Embedding di Host
- **Task Key:** STORA-671
- **Type:** Story
- **Summary:** Locale editor `ms` (Bahasa Melayu) bawaan
- **Description:** `EditorLocale` hanya `en` dan `id` (`packages/editor/src/i18n/locales/`). Host bisa memakai `translations` sebagai sementara, tapi bahasa Melayu dipakai seller MY.
- **Priority:** Low
- **Status:** To Do
- **Package:** `@kubuild/editor`
- **Dependencies:** None
- **Acceptance Criteria:**
  - `locales/ms.ts` lengkap (kunci sama dengan `en.ts`); tes kelengkapan kunci untuk semua locale.
  - `language-switcher` menampilkan Bahasa Melayu.

### STORA-672
- **Epic:** Embedding di Host
- **Task Key:** STORA-672
- **Type:** Story
- **Summary:** Guide pengembangan host dengan paket KUBUILD di-link dari folder lokal
- **Description:** Host mengembangkan KUBUILD dan aplikasinya bersamaan: paket di-link ke folder repo selama pengembangan, lalu pindah ke versi npm setelah rilis. Gotcha yang perlu ditulis:
  - React ganda: paket yang di-link me-resolve `react` dari `node_modules` repo KUBUILD → wajib `resolve.dedupe: ['react', 'react-dom']` di Vite.
  - `pnpm run dev` (tsup `--watch`) harus jalan agar `dist/` selalu baru.
  - Tailwind v4 `@source` harus menunjuk ke `dist` editor yang di-link. Playground memakai `@source "../../../packages/editor/src"` (`apps/stora-playground/src/index.css:2`) karena ada di workspace yang sama; host yang me-link paket memakai path `dist`, jangan disalin dari playground.
  - `optimizeDeps` Vite untuk paket yang di-link.
  - Langkah balik ke versi npm.
  Gabungkan dengan STORA-539 ("Embedding KUBUILD in a host app", In Progress).
- **Priority:** Medium
- **Status:** To Do
- **Package:** `apps/docs`
- **Dependencies:** STORA-539
- **Acceptance Criteria:**
  - Langkah link/unlink yang bisa diulang (npm dan pnpm), diuji dengan host Vite kosong.
  - Daftar error umum + solusinya ("Invalid hook call", class editor tidak ter-generate).

### STORA-673
- **Epic:** Embedding di Host
- **Task Key:** STORA-673
- **Type:** Story
- **Summary:** Nyatakan syarat Tailwind v4 untuk editor (opsional: CSS editor prebuilt)
- **Description:** Editor memakai class khusus v4 (`shadow-xs` ×82, `rounded-xs` ×11, `outline-hidden` ×1) dan mengandalkan Tailwind milik host lewat `@source` (`apps/stora-playground/src/index.css:1-2`; playground menunjuk ke `packages/editor/src`, host dari npm menunjuk ke `node_modules/@kubuild/editor/dist`). Host dengan Tailwind v3 akan kehilangan style tanpa error. Minimal: tulis syaratnya di README `@kubuild/editor` dan guide integrasi Vite. Opsional (lebih kuat): kirim `@kubuild/editor/styles.css` prebuilt yang di-scope ke root editor tanpa preflight global, sehingga host bebas versi Tailwind.
- **Priority:** Medium
- **Status:** To Do
- **Package:** `@kubuild/editor`, `apps/docs`
- **Dependencies:** None
- **Acceptance Criteria:**
  - Docs menyebut "Tailwind v4 + `@source` ke `@kubuild/editor/dist`" sebagai syarat (atau CSS prebuilt sebagai alternatif).
  - Bila CSS prebuilt dibuat: tidak ada selector global di luar root editor (dites), dan ukurannya dilaporkan.

---

# Epic 70 — Editor UX untuk Host

Ditambahkan 2026-12-08 dari diskusi integrasi Gurita+: tampilan editor harus mengikuti design system host, kanvas seller tidak boleh "hilang" karena tergeser, dan klik di kanvas tidak boleh menjalankan aksi halaman.

### STORA-675
- **Epic:** Editor UX untuk Host
- **Task Key:** STORA-675
- **Type:** Story
- **Summary:** Token tema UI editor (`--kb-ui-*`) + mode gelap
- **Description:** Editor memakai ±3.400 class warna Tailwind langsung (`slate-*` 2.098, `blue-*` 769, `emerald`/`red`/`amber` ±490) di 51 file plus 92 hex inline, tanpa variabel CSS dan tanpa `dark:`. Host (Gurita+: `--bg`, `--card`, `--tx`, `--brand` merah, `--grn`/`--amb`/`--sky`/`--ind`, Inter, `.dark`/`[data-theme=dark]`) tidak bisa menyesuaikan tampilan selain menimpa palet Tailwind secara tambal sulam. Ganti dengan token semantik: `--kb-ui-bg`, `--kb-ui-surface`, `--kb-ui-surface-muted`, `--kb-ui-border`, `--kb-ui-fg`, `--kb-ui-fg-muted`, `--kb-ui-accent`, `--kb-ui-accent-fg`, `--kb-ui-selection` (terpisah dari accent: outline seleksi kanvas), `--kb-ui-danger`/`success`/`warning`, `--kb-ui-radius`, `--kb-ui-font`. Default = tampilan sekarang. Root editor diberi `data-kubuild-editor`; mode gelap lewat `[data-theme=dark]` / `.dark` di ancestor.
- **Priority:** High
- **Status:** To Do
- **Package:** `@kubuild/editor`, `apps/docs`
- **Dependencies:** Sejalan STORA-673 (CSS editor prebuilt)
- **Acceptance Criteria:**
  - Codemod class warna → utilitas token; hex inline (overlay kanvas, picker, action builder) ikut token. Sisa warna literal hanya untuk konten dokumen (bukan chrome).
  - Tanpa override, tampilan identik (cek screenshot panel utama sebelum/sesudah).
  - Contoh tema host di playground (`?theme=gurita`) + mode gelap.
  - Docs: daftar token + contoh pemetaan dari design system host.

### STORA-676
- **Epic:** Editor UX untuk Host
- **Task Key:** STORA-676
- **Type:** Story
- **Summary:** Navigasi kanvas `'scroll'` (gaya editor web) selain `'free'` (gaya Figma)
- **Description:** Pan/zoom kanvas selalu aktif di mode edit (`canvas.tsx`, `useCanvasPanZoom({ enabled: !previewMode })`) tanpa opsi host. Untuk seller, kanvas tak terbatas membuat halaman mudah "hilang". Tambah `config.canvas.navigation: 'free' | 'scroll'` + `allowZoom`.
- **Priority:** High
- **Status:** Done (2026-12-08). `navigation: 'scroll'`: hanya halaman aktif (atau artboard komponen yang sedang diedit), posisi tetap di tengah, scroll vertikal saja dan berhenti di atas/bawah halaman (`constrainScrollPan`, tinggi diukur `ResizeObserver`), drag latar/sentuh ikut scroll vertikal, hand tool / Space / klik tengah / shortcut H-V / drag artboard mati, tanpa dot-grid. Zoom default mati dan halaman di-fit ke lebar kanvas bila lebih lebar (`computeScrollFitZoom`, maks 100%); `allowZoom: true` mengembalikan toolbar zoom (tanpa tombol hand). Root kanvas punya `data-canvas-navigation`. Diuji juga di browser (playground `?canvas=scroll`, `&zoom=1`).
- **Package:** `@kubuild/editor`
- **Dependencies:** None

### STORA-677
- **Epic:** Editor UX untuk Host
- **Task Key:** STORA-677
- **Type:** Bug
- **Summary:** Klik elemen di kanvas editor menjalankan action pipeline (mis. `navigate`) dan membuka halaman lain
- **Description:** Ditemukan saat uji STORA-676 (berlaku juga di mode `'free'`): di playground, klik tombol "Get Started" di kanvas editor langsung pindah ke `/docs` — perubahan yang belum disimpan bisa hilang. `NodeRenderer.handleClick` (`packages/renderer/src/renderer.tsx:170`) memanggil `executeNodeActions` untuk trigger `click` tanpa cek `mode`; aksi lama (`props.action`) sudah dibatasi `allowBuiltinHandlers: mode !== 'editor'`, pipeline modern belum. Sebagian aksi mungkin memang sengaja jalan di editor (buka/tutup modal agar trigger terlihat reaktif), jadi yang perlu dicegah minimal aksi yang keluar dari editor: `navigate`, `api_request`, submit form, `track_event`, `copy_clipboard`.
- **Priority:** Highest
- **Status:** Done (2026-12-08). Keputusan owner: di editor TIDAK ada aksi yang jalan (termasuk open_modal). `KubuildRenderer` mengisi `RenderContext.renderMode` dari prop `mode`; `executeNodeActions` (opsi `mode`, fallback `context.renderMode`) mengembalikan `skipped: 'editor'` untuk trigger apa pun; `handleFormSubmit` menolak submit di editor (tanpa validasi/pipeline/`onFormSubmit`). Action Debugger memang hanya mencatat saat Preview, jadi tidak ada log 'dilewati'. Diuji di browser: klik tombol ber-`navigate` di kanvas hanya memilih; di Preview tetap pindah. Catatan terpisah: navigasi di Preview me-reload seluruh tab editor (perilaku lama).
- **Package:** `@kubuild/renderer`
- **Dependencies:** None
- **Acceptance Criteria:**
  - Di `mode="editor"`, klik tidak pernah memicu navigasi, request jaringan, pixel, atau clipboard; aksi state lokal (modal/collapsible) tetap sesuai perilaku yang disengaja.
  - Action Debugger tetap mencatat aksi yang dilewati (supaya penulis tahu aksinya ada).
  - Tes regresi dengan pipeline `navigate` di editor vs runtime.

---

# Epic 71 — Interaksi tanpa Kode

Ditambahkan 2026-12-08 dari diskusi integrasi Gurita+: seller ingin membuat kalkulator dan kuis di halaman jualan. Seller **tidak** menulis JavaScript yang jalan di halaman: halaman memuat checkout dan data pembeli, sehingga script seller bisa membaca data pembeli, mengganti tujuan pembayaran, atau menyentuh sesi (sejalan ARCHITECTURE §31–32 dan `sanitizeHtml` yang membuang `<script>` di `html-embed`). Interaksi dibangun dari blok no-code; kode bebas hanya lewat iframe sandbox di origin terpisah (STORA-681, ditunda).

Kondisi awal: input form ada (`input`, `select`, `radio`, `checkbox`, `switch`), slider belum. Interpolasi `{{ path }}` hanya mengambil nilai, sengaja tanpa evaluasi ekspresi (`packages/core/src/runtime/binding-resolver.ts`). Belum ada blok kalkulator/kuis.

Urutan: STORA-678 → STORA-679 → STORA-680; STORA-681 menunggu permintaan nyata yang tidak tertampung blok.

### STORA-678
- **Epic:** Interaksi tanpa Kode
- **Task Key:** STORA-678
- **Type:** Story
- **Summary:** Evaluator rumus aman (`@kubuild/core`) + teks/nilai terhitung
- **Description:** Bahasa rumus mini untuk dokumen: angka, string, boolean; operator `+ - * / %`, perbandingan, `&& || !`, kurung; fungsi `round(x, digit?)`, `floor`, `ceil`, `min`, `max`, `abs`, `clamp(x, a, b)`, `if(cond, a, b)`; referensi nilai `form.<field>`, `vars.<key>`, `calc.<id>.<output>`. Parser + evaluator sendiri (tokenizer → AST → evaluasi), **tanpa `eval` / `new Function` / akses properti objek JS** (tidak ada `__proto__`, `constructor`, pemanggilan method). Hasil dipakai di (a) prop terhitung `{{= rumus }}` di teks/atribut, (b) output blok kalkulator (STORA-679), (c) nanti tampil/sembunyi bersyarat.
- **Priority:** High
- **Status:** To Do
- **Package:** `@kubuild/core` (subpath ringan tanpa zod, seperti `@kubuild/core/head`), `@kubuild/schema`, `@kubuild/renderer`
- **Dependencies:** None
- **Acceptance Criteria:**
  - `parseFormula(source)` mengembalikan AST atau error ber-posisi (untuk pesan di inspector); `evaluateFormula(ast, scope)` murni dan sinkron.
  - Batas keamanan: panjang rumus, kedalaman AST, jumlah node, dan tanpa loop/rekursi; nama di luar scope = error, bukan `undefined` diam-diam. Tes fuzz: input acak tidak pernah melempar di luar `FormulaError` dan tidak mengakses global.
  - Pembagian nol, `NaN`, `Infinity` → nilai/diagnostik yang terdefinisi (bukan crash).
  - Skema: rumus disimpan sebagai string di prop; `validateDocument` mem-parse dan melaporkan rumus rusak sebagai warning ber-`nodeId`.
  - Renderer: `{{= … }}` dievaluasi saat render dengan scope form/variabel/kalkulator; ekspor statis menulis nilai awal + diagnostik (tanpa runtime interaktif).

### STORA-679
- **Epic:** Interaksi tanpa Kode
- **Task Key:** STORA-679
- **Type:** Story
- **Summary:** Blok Kalkulator (input + output rumus) dan input slider
- **Description:** Komponen `calculator`: kontainer yang memegang input (angka, slider, pilihan, radio, switch) dan daftar output `{ id, label, formula, format }`. Format: angka, persen, mata uang (kode currency dari host/`variables`, mengikuti negara toko di Gurita+), durasi. Nilai output terbaca di luar blok lewat `{{ calc.<id>.<output> }}` dan bisa dibawa aksi (mis. tombol "Pesan" mengirim `quantity`/varian ke checkout host lewat `actionRegistry`). Tambah komponen form `slider` (min/max/step, label nilai).
- **Priority:** High
- **Status:** To Do
- **Package:** `@kubuild/components`, `@kubuild/renderer`, `@kubuild/editor`
- **Dependencies:** STORA-678
- **Acceptance Criteria:**
  - Inspector: editor daftar output (tambah/urut/hapus, rumus dengan validasi langsung + daftar nama input yang tersedia); perubahan lewat command (undo/redo).
  - Runtime: hasil diperbarui saat input berubah tanpa submit; aksesibel (`aria-live` untuk hasil, label input).
  - Editor: kalkulator interaktif di kanvas tetap aman (STORA-677: tanpa aksi); nilai contoh dari input default.
  - Trigger `change` pada kalkulator → pipeline (mis. `track_event` `calc_used`, sekali per sesi bila diset).
  - SSR/hydration: hasil awal identik server-klien.
  - Template contoh: kalkulator ongkir/berat, cicilan, kebutuhan produk (mis. "berapa botol untuk 30 hari").

### STORA-680
- **Epic:** Interaksi tanpa Kode
- **Task Key:** STORA-680
- **Type:** Story
- **Summary:** Blok Kuis (langkah, skor/tag, halaman hasil, rekomendasi, lead)
- **Description:** Komponen `quiz`: daftar pertanyaan (pilihan tunggal/ganda, opsi bergambar, wajib/opsional), mode penilaian **skor** (poin per opsi, hasil per rentang) atau **tag** (opsi memberi tag, hasil = tag terbanyak). Hasil = slot konten bebas (anak node per hasil) + data hasil yang bisa dipakai blok lain (`{{ quiz.<id>.result }}`). Opsi langkah "minta kontak" (nama/WA/email) sebelum hasil — tersimpan lewat `RenderContext.onFormSubmit` host (lead masuk data pelanggan Gurita+). Rekomendasi produk per hasil memakai field `type: 'custom'` (STORA-668) sehingga host menyediakan picker produk.
- **Priority:** Medium
- **Status:** To Do
- **Package:** `@kubuild/components`, `@kubuild/renderer`, `@kubuild/editor`
- **Dependencies:** STORA-678 (rentang skor/kondisi), STORA-668 (sudah)
- **Acceptance Criteria:**
  - Editor: panel pertanyaan/opsi/hasil (drag urutan, pratinjau per langkah di kanvas lewat pemilih langkah, bukan klik — STORA-677); semua lewat command.
  - Runtime: navigasi maju/mundur, progress bar, validasi wajib, hasil deterministik untuk jawaban yang sama; state tidak hilang saat re-render.
  - Trigger baru `quiz_start`, `quiz_step`, `quiz_complete` untuk pipeline (`track_event` → pixel).
  - Lead: data kontak hanya dikirim ke host (`onFormSubmit`), tidak disimpan di dokumen; consent teks bisa diatur.
  - SSR menampilkan langkah pertama; hydration bersih.
  - Template contoh: "Cari skincare yang cocok", "Paket mana yang pas untuk tokomu".

### STORA-681
- **Epic:** Interaksi tanpa Kode
- **Task Key:** STORA-681
- **Type:** Story
- **Summary:** Blok "Kode kustom" dalam iframe sandbox di origin terpisah
- **Description:** Jalan terakhir untuk kebutuhan yang tidak tertampung blok (widget unik, game kecil). HTML/CSS/JS seller dirender di `<iframe sandbox="allow-scripts">` **tanpa** `allow-same-origin`, dari origin terpisah milik host (mis. `usercontent.<domain>`, disediakan host lewat prop/konfigurasi), sehingga tidak bisa menyentuh halaman, checkout, cookie, atau sesi. Komunikasi ke halaman hanya lewat `postMessage` dengan skema pesan ber-allowlist yang dipetakan ke aksi aman (buka/tutup modal, set nilai kalkulator/kuis, `track_event` ber-nama tertentu); pesan lain dibuang + diagnostik.
- **Priority:** Low
- **Status:** To Do (ditunda sampai ada permintaan nyata yang tidak tertampung STORA-679/680)
- **Package:** `@kubuild/components`, `@kubuild/renderer`, `@kubuild/editor`, `apps/docs`
- **Dependencies:** Infra host (origin terpisah + CSP)
- **Acceptance Criteria:**
  - Tanpa `sandboxOrigin` dari host, blok tidak dirender (placeholder + diagnostik), tidak pernah fallback ke `srcdoc` di origin halaman.
  - Validasi `event.origin` dan `event.source` untuk setiap pesan; ukuran pesan dibatasi; tinggi iframe diatur lewat pesan `resize` ber-batas.
  - Di editor: iframe dipratinjau non-interaktif kecuali tombol "Jalankan" eksplisit; tidak ada pesan yang diteruskan ke aksi (STORA-677).
  - Docs keamanan untuk host: origin terpisah wajib, CSP `frame-src`, kebijakan paket/ToS seller.

---

# Epic 69 — Akurasi Dokumentasi

### STORA-674
- **Epic:** Akurasi Dokumentasi
- **Task Key:** STORA-674
- **Type:** Bug
- **Summary:** Guide custom-components menjelaskan API plugin yang belum ada
- **Description:** `apps/docs/content/docs/guides/custom-components.mdx` menjelaskan `KubuildPlugin { name, version, components?, actions?, sidebarTabs? }`, padahal belum ada implementasinya di `packages/*`; baru ada di `docs/PRD_CUSTOM_COMPONENTS_PLUGINS.md` (status "Ready for Sprint Planning"). Host akan mencoba memakainya dan gagal.
- **Priority:** Medium
- **Status:** To Do
- **Package:** `apps/docs`
- **Dependencies:** None
- **Acceptance Criteria:**
  - Bagian plugin ditandai "Planned" (atau dihapus) sampai sistem plugin dirilis; contoh yang tersisa dijalankan sebagai tes (sejalan STORA-556).
  - `llms.txt` / `llms-full.txt` ikut diperbarui.
