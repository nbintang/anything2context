# @anything2context/ui

## 0.1.0-alpha.0

### Minor Changes

- eebf1cb: Discover local agent skills in the Skills Library, manage source references, and review package imports into My Skills.

### Patch Changes

- Standardize contextual actions across registered projects, Context, and skill inventories. Open the same menu with the row button, right-click, or Shift+F10. Add Context document duplication, reviewed skill supporting-file actions, and reviewed moves within Context trees and skill packages.
- Validate project skills by their root manifest. Edit supporting text files and review folder creation, rename, and removal in the project skill editor. Keep editor actions visible when scrolling and group the editing modes.
  
  Keep the project Skills list available when an older server omits unreadable package diagnostics.
  
  Keep editing modes in the sticky project skill header and pin the formatting toolbar directly below it when scrolling.
- Show activation, editable description, package metadata, and validation in a compact Project Skill Properties panel.
- Show concise descriptions and source badges in project Skills. Use the Add Skills menu to create a skill or import a ZIP in a dialog.
- Browse skill packages in a compact, resizable Explorer. Use keyboard navigation, contextual actions, and inline rename with review. Refresh the package tree while keeping editor drafts.
- eebf1cb: Use shared shadcn controls and load skill pages asynchronously during infinite scroll in My Skills and Agent Sources.
- Group visual editor controls in a compact toolbar, reduce the height of buttons and menu rows, add a shared Insert and slash menu, and make formatting accessible from the keyboard and on narrow screens.
