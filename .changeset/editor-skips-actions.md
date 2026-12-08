---
'@kubuild/core': patch
'@kubuild/renderer': patch
---

Fix: the editor canvas no longer runs page behavior (STORA-677). With `mode="editor"`, `KubuildRenderer` now runs no action pipeline for any trigger (click, change/blur/focus, expire, ...) and forms neither submit nor call `RenderContext.onFormSubmit`; previously clicking a button with a `navigate` step on the canvas left the editor. The mode reaches every component through the new `RenderContext.renderMode` (set by the renderer), `executeNodeActions` takes a `mode` option and reports `skipped: 'editor'`. Preview / `mode="runtime"` is unchanged.
