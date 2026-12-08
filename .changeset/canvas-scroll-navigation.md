---
'@kubuild/editor': minor
---

Add `config.canvas.navigation: 'scroll'` (STORA-676), a web-page style canvas next to the default Figma-style `'free'` one: only the active page (or the component artboard being edited) is shown, centered, scrolling vertically within its bounds; no hand tool, Space/middle-click panning, H/V shortcuts or artboard dragging, and no dot grid. Zoom is off by default there (the page is fitted to the canvas width when it is wider); `config.canvas.allowZoom: true` brings the zoom controls back. `useCanvasPanZoom` gains `navigation`, `allowZoom` and `constrainPan` options, and `computeScrollFitZoom` / `constrainScrollPan` are exported.
