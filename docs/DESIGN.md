# Tsumiki design

Calm, in the style of shadcn/ui: neutral zinc tones, one accent color, Geist as the typeface. Content sits in cards on a slightly tinted page. Building blocks, the meaning of "tsumiki", are the visual motif. The existing screens are the reference for new ones.

Token values (colors, radii, shadows) are defined in `src/styles.css`. This file explains how to use them.

## Space and continuity

Tsumiki is a workspace, not a website. Two rules come before any single component:

- **Width carries work, not air.** Give spare width to a second list or to the open item. Do not center narrow columns on wide screens and do not stretch one row across them. Only running text has a maximum width. Layouts react to the space they have (container queries), because the sidebar and the side panel change it.
- **Nobody has to find their place again.** Opening, editing and closing an item keeps the scroll position, the selection and unsent text.

## Navigation and interaction

- The sidebar is the same on every page: workspace menu, "New" and search, then "Inbox" and "My work", then "Pinned" and "Projects". Each project is one row with a colored tile and its number of open issues. Hovering reveals shortcuts to its docs and a new issue. "Pinned" is hidden without pins.
- All project pages share one header of 52 px: tile and project name, "Issues" and "Docs" as sections, then "All issues", "Assigned to me", "Unassigned", "Snoozed" and the saved views as tabs, and on the right "Board" and "List", the filter and the settings. The tabs move to a second line if the header is narrower than about 800 px.
- Issue and todo details open to the right of the list and take 26 % of the window, between 380 and 600 px. Below 1100 px the panel overlays the page, on mobile it fills the screen. Its header has buttons for a comment and for the previous and next item. Esc closes it.
- On a wide panel the fields stand in two columns.
- The comment box is above the activity, because the newest entry comes first.
- Details list their fields as rows: icon and name on the left, the value on the right. The value is a button that opens a menu for a single choice, or a popover for labels, effort, dates and reminders. Labels are saved when the popover closes, the others with "Set" or "Save". Fields owned by a source are disabled and show a lock. `src/components/properties.tsx` does this for the panel and the full page.
- Titles are edited by clicking them, descriptions with "Edit" next to the text. Task checkboxes in non-synced issue descriptions can be toggled directly while reading. Do not add edit dialogs for issues or todos. The dialog with all fields is only for creating an issue.
- Lists use one card per group: the group title with its count on top, then rows separated by 1 px lines. `ItemGroup` in `src/components/item-row.tsx` does this.
- From 1216 px, a page shows its groups in two columns (`Columns` in `item-row.tsx`). "My work" has what is due and started on the left and the rest on the right. The issue list has Backlog and Todo on the left and everything that has started on the right. The inbox has "Needs you" on the left and "Updates" on the right.
- The full page of an issue has its fields at the right edge. From about 1600 px the activity stands next to the text.
- "My work" has no page header. It opens with a strip of 80 px: title, date, four counts and the illustration. A count leads to its group.
- List rows are 36 px high, 44 px on touch screens and 48 px on mobile. Status or checkbox, priority and the title are on the left, followed by the labels. Everything on the right sits in columns of a fixed width, so it can be scanned from top to bottom. In a project the key comes before the title.
- Status, priority, due date and assignee in a row open their menu on click. An empty value shows a plus on hover. These cells are not in the tab order, because every field has a shortcut.
- A group title shows a button to select items on hover, on touch screens always. While selecting, a checkbox takes the place of the status or the todo checkbox, a click on a row selects it, and the group title selects the whole group. A bar at the bottom center holds the count and the actions (`src/components/selection-bar.tsx`), with icons only below 1024 px. Toasts move above it. The shortcuts for one item then apply to all selected ones. Esc ends the selection before it closes the details.
- Board columns scroll on their own, so their titles stay in view. The plus in a column title and the "New issue" button at the end of an expanded column create an issue with that status. A swipe scrolls a column even on a card. Holding a card for a moment picks it up.
- Board cards show key, effort, priority and assignee on top, then the title, then labels, snooze indicator and due date. Empty values are left out.
- On mobile, rows leave out key, effort, labels and project. The space for the priority stays, so all titles start at the same position.
- While data loads, skeletons from `src/components/ui/skeleton.tsx` hold its place and announce what is loading.
- Toasts appear at the bottom center for eight seconds, one at a time. They offer "Undo" or "Open".
- On mobile the bottom bar holds "Inbox", "My work", the create button, "Projects" and "Search". "Projects" opens projects and pins.
- On desktop, the button next to the workspace menu or Ctrl/⌘ B switches between the full sidebar and an icon bar with tooltips. The right edge can be dragged or moved with the arrow keys. Home and End pick the smallest and largest width, double-click or Enter restores the default. The browser remembers width and state.
- "Docs" opens the project files in the main area. In the editor the compact file tree sits with the document details. If less than 960 px are left, for example next to an open issue, the details move below the text. From 1152 px, the preview stands next to the editor (`src/components/doc-mode.ts`). The path in the header leads to the project and the docs overview.
- "Settings" has the sections "Account", "Notifications", "Workspace" and "Integrations". An accent line marks the current one. Settings, the theme switch, keyboard shortcuts and "Sign out" are in the account menu.
- "Integrations" uses a category rail ("All", "Issue sync" for workspace admins, "Notifications", "Agents & API") beside uniform inventory groups and a right-hand inspector panel (360–480 px, overlaying below 1100 px and full-screen on mobile) for details, editing and choosing a provider to add. Failing syncs or destinations surface in a banner at the top and a dot in the rail; one-time secrets and revoke confirmations use a modal.
- View switchers and filters share a z100 surface with 2 px inner spacing. The selected segment has its own rounding and a z0 surface.
- Due dates and absolute reminders use a date field with a calendar popover. Dates can also be typed as `YYYY-MM-DD`. Arrow down opens the calendar.
- Times can be typed as `HH:MM` or four digits. The clock icon or arrow down opens the hour and minute picker, "Set" applies it.
- "Create workspace" is only in the workspace menu and opens a dialog. Cancelling keeps the current page.
- "Statistics" is reached from the workspace menu, the command palette or `G S`, rather than taking permanent space in the sidebar or project headers. It uses shadcn/ui charts (`src/components/ui/chart.tsx`) and cards in a container-query grid with project and range filters in the page header.
- Workspaces are renamed under "Settings" → "Workspace", projects under "Project settings" in the project header, next to the statuses.

### Keyboard shortcuts

`?` shows the list in the app, defined in `src/components/shortcuts.tsx`. Shortcuts without Ctrl or ⌘ are inactive in input fields and while a dialog is open. The sidebar shortcut is also inactive in input fields. Add new shortcuts to that list.

## Color

- **z0:** inputs, menus, dialogs
- **z50:** sidebar, hover, highlighted rows
- **z100:** active navigation, segmented controls
- **z200:** borders
- **z300:** dividers, inactive priority bars
- **z500:** meta text, keys
- **z600:** secondary text
- **z700:** icons, button text
- **z900:** main text, primary button
- **canvas:** page background
- **card:** cards, raised above the canvas in both themes
- **well:** board columns, below the cards they hold
- **tint:** the banner behind the illustration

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

**Overdue:** `destructive`, lighter in dark mode so that small text stays readable.

## Typography

- Geist for the UI, Geist Mono for issue keys, code and shortcuts
- 14 px default, 13 px compact (buttons, tables), 12 px meta text, 15 px body text in docs and issues, 18–28 px page titles
- Page titles use `letter-spacing: -0.02em` and weight 600

## Shape and spacing

- Radii: 6 px small buttons, 8 px buttons and inputs, 10 px cards and menus, 12 px panels
- 1 px borders in z200, only light shadows, slightly stronger for menus and popovers
- Sidebar 240 px by default (200–400 px, 64 px collapsed)
- Pages have 16 px padding and 12 px between cards, 12 px padding on mobile
- Board columns are 224–512 px wide with 10 px gaps and fill the height of the page

## Components

Use what exists in `src/components/ui` before adding anything, then shadcn components based on Base UI. Icon-only buttons get a tooltip. The command palette uses Base UI Autocomplete. Suggestions while writing use the CodeMirror one in docs and `src/components/suggestions.tsx` in text fields. Both open at the text, take their entries from `src/lib/suggest.ts`, and leave the focus where it is. Enter chooses, in text fields also Tab. Esc closes only the list.

## Illustration

- `BlockScene` is a landscape of blocks around the mark, with a sun in light mode and a moon in dark mode. It appears in the strip of "My work" and on the sign-in page. It never takes space from the list. Do not add it to working views such as the board. Its warm colors belong to the illustration only.
- Empty states show their icon on a small stack of blocks (`EmptyState`).
- Project tiles use `shadow-block`, a light top and dark bottom edge.

## Logo

Four blocks form a T, the bottom one in the accent color. Files in `docs/brand/`:

- `tsumiki-mark.svg` for light backgrounds
- `tsumiki-mark-dark.svg` for dark backgrounds
- `tsumiki-app-icon.svg` as app and PWA icon. The app imports this file, so do not move it without updating the imports and the Dockerfile.

Wordmark: "tsumiki" in lowercase, Geist 600, `letter-spacing: -0.03em`, to the right of the mark.
