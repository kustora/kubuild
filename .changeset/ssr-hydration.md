---
'@kubuild/renderer': patch
---

Prerender + hydrate contract (STORA-665). Every default component, starter block and the starter page now hydrate without a mismatch in React 18 and 19, tested with `renderToString` → `hydrateRoot` (including pages hydrated hours later). Fixes React 18: its server renderer HTML-escaped `<style>` text (`"` → `&quot;`), so the responsive/state/animation CSS of prerendered pages had broken selectors and hydration replaced the whole page; `<style>` elements now render raw, `<`-escaped CSS (`styleElementHtml`, `escapeStyleElementContent` exported). CI runs the renderer suite on React 18 too. New guide: "Prerender + Hydrate".
