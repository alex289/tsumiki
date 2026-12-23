# Tsumiki design

Plain, in the style of shadcn/ui: neutral zinc tones, one accent color, Geist as the typeface. The existing screens are the reference for new ones.

Token values (colors, radii, shadows) are defined in `src/styles.css`. This file explains how to use them.

## Navigation and interaction

- The sidebar is the same on every page: workspace menu, "New" and search, then "Inbox" and "My work", then "Pinned" and "Projects". Each project is one row with a colored tile and its number of open issues. Hovering reveals shortcuts to its docs and a new issue. "Pinned" is hidden without pins.
- All project pages share one header: tile and project name, "Issues" and "Docs" as sections, plus "Board" and "List" for issues. Below it, "All issues", "Assigned to me", "Unassigned" and the saved views are tabs.
- Issue and todo details open to the right of the list (400 px). Below 1100 px the panel overlays the page, on mobile it fills the screen. Esc closes it.
- List rows are at least 40 px high, 48 px on mobile. Status or checkbox on the left, labels, project, key and due date on the right.
- Toasts appear at the bottom center for eight seconds, one at a time. They offer "Undo" or "Open".
- On mobile the bottom bar holds "Inbox", "My work", the create button, "Projects" and "Search". "Projects" opens projects and pins.
- On desktop, the button next to the workspace menu or Ctrl/⌘ B switches between the full sidebar and an icon bar with tooltips. The right edge can be dragged or moved with the arrow keys. Home and End pick the smallest and largest width, double-click or Enter restores the default. The browser remembers width and state.
- "Docs" opens the project files in the main area. In the editor the compact file tree sits with the document details. The path in the header leads to the project and the docs overview.
- "Settings" has the sections "Account", "Notifications", "Workspace" and "Integrations". An accent line marks the current one. Settings, the theme switch, keyboard shortcuts and "Sign out" are in the account menu.
- View switchers and filters share a z100 surface with 2 px inner spacing. The selected segment has its own rounding and a z0 surface.
- Due dates and absolute reminders use a date field with a calendar popover. Dates can also be typed as `YYYY-MM-DD`. Arrow down opens the calendar.
- Times can be typed as `HH:MM` or four digits. The clock icon or arrow down opens the hour and minute picker, "Set" applies it.
- "Create workspace" is only in the workspace menu and opens a dialog. Cancelling keeps the current page.
- Workspaces are renamed under "Settings" → "Workspace", projects under "Project settings" in the project header, next to the statuses.

### Keyboard shortcuts

`?` shows the list in the app, defined in `src/components/shortcuts.tsx`. Shortcuts without Ctrl or ⌘ are inactive in input fields and while a dialog is open. The sidebar shortcut is also inactive in input fields. Add new shortcuts to that list.

## Color

- **z0:** page background, cards
- **z50:** sidebar, hover, highlighted rows
- **z100:** active navigation, segmented controls
- **z200:** borders
- **z300:** dividers, inactive priority bars
- **z500:** meta text, keys
- **z600:** secondary text
- **z700:** icons, button text
- **z900:** main text, primary button

Use the semantic Tailwind names mapped to these in `src/styles.css` (`bg-background`, `text-subtle`, `border-divider`). The scale is mirrored in dark mode.

**Accent (`brand`):** active project, badges, focus and "via MCP" (12 % accent background with `agent` text). Use it sparingly.

**Status categories** each have a color and an icon, so color is never the only signal:

| Category | Icon |
| --- | --- |
| Backlog | dashed circle |
| Todo | circle |
| In Progress | half-filled circle |
| Review (custom status, category In Progress) | three-quarters filled |
| Done | filled circle with check mark |

**Labels:** a dot in the label color inside a neutral chip.

**Overdue:** `destructive`.

## Typography

- Geist for the UI, Geist Mono for issue keys, code and shortcuts
- 14 px default, 13 px compact (buttons, tables), 12 px meta text, 15 px body text in docs and issues, 24–28 px page titles
- Page titles use `letter-spacing: -0.02em` and weight 600

## Shape and spacing

- Radii: 6 px small buttons, 8 px buttons and inputs, 10 px cards and menus, 12 px panels
- 1 px borders in z200, only light shadows, slightly stronger for menus and popovers
- Sidebar 240 px by default (200–400 px, 64 px collapsed)
- Board columns at least 208 px wide with 16 px gaps

## Components

Use what exists in `src/components/ui` before adding anything, then shadcn components based on Base UI. Icon-only buttons get a tooltip. The command palette uses Base UI Autocomplete, wikilink suggestions use the CodeMirror one.

## Logo

Four blocks form a T, the bottom one in the accent color. Files in `docs/brand/`:

- `tsumiki-mark.svg` for light backgrounds
- `tsumiki-mark-dark.svg` for dark backgrounds
- `tsumiki-app-icon.svg` as app and PWA icon. The app imports this file, so do not move it without updating the imports and the Dockerfile.

Wordmark: "tsumiki" in lowercase, Geist 600, `letter-spacing: -0.03em`, to the right of the mark.
