---
'@kubuild/components': minor
'@kubuild/core': minor
'@kubuild/editor': minor
---

Add host-provided inspector controls for prop fields (STORA-668). A `propFields` entry can now be `type: 'custom'` with a `control` id; hosts pass the React control through `KubuildEditor`'s (or `InspectorPanel`'s) `customFieldControls`. The control commits through `UPDATE_PROPS` (undoable, checked by `validateProps`), only its JSON value is stored in the document, and a missing or crashing control falls back to a read-only JSON view with an `UNKNOWN_FIELD_CONTROL` / `FIELD_CONTROL_ERROR` diagnostic.
