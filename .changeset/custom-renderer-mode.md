---
"@kubuild/renderer": minor
---

Mount custom component renderers as React elements and pass the render mode (STORA-670). `ComponentDefinition.renderer` is no longer called as a plain function, so its hooks belong to it — switching a node between renderers with different hooks no longer breaks the whole page — and `memo`/`forwardRef`/`lazy` renderers now work. Renderers receive a `mode` prop (`'editor' | 'runtime'`), and `useRenderMode()` reads it anywhere below them. `CustomRendererProps` and `CustomComponentRenderer` are exported.

Behavior change: render errors in a custom renderer are now handled by `ComponentErrorBoundary` (same error box / hidden placeholder, plus an `onDiagnostic` report). During `renderToString` a throwing custom component renders a `Suspense` fallback (`data-kubuild-pending`) and switches to client rendering instead of the old inline error markup; React's development build embeds the error message there, so prerender with `NODE_ENV=production`.
