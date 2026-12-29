# GigFlow accessibility review (30 Dec 2026)

## How it was checked

- A one-off **axe-core** scan (WCAG 2.0/2.1 A and AA plus best-practice rules) of 11 screens (login, register,
  dashboard, board, table, lead detail, new-lead dialog, follow-ups, done tab, Copilot, trash) at **1440, 1024,
  768, 390 and 360 px**, in **light and dark** themes = 110 scans. axe-core was run from outside the repo and is
  not a dependency of the project.
- First scan: 6 failing rules. After the fixes below, the same scan reported **0 violations**.
- Permanent checks (no new dependency) in `e2e/tests/accessibility.spec.ts`: one main landmark and one h1 per
  page, every form control has a name, dialog focus trap / Escape / focus return, phone drawer behaviour, no
  sideways scrolling at the five widths, and text-colour contrast of the theme tokens. 10 deliberate
  regressions were each caught by these tests.

## Fixed

| Problem | Fix |
|---|---|
| Light-grey and dark-mode muted text, and white on the lighter blue, were below 4.5:1 | Text tokens darkened/lightened; buttons and links use the darker brand blue; success and error text colours darkened |
| Stage / source / sort filters on Leads and the search box had no accessible name | `aria-label` on each |
| Login and register had no `main` landmark | Wrapped in `<main>` |
| Board columns were duplicate landmarks, headings skipped a level | Columns are labelled groups, headings are h2 |
| Scrollable tables on the dashboard could not be reached by keyboard | Focusable labelled regions |
| On phones the closed menu drawer was still tabbable and read aloud | Hidden while closed; Escape closes it and returns focus to the menu button; `aria-expanded` added |

## Already good (checked, not changed)

Dialog: `role="dialog"`, `aria-modal`, labelled by its title, focus moves in, Tab/Shift+Tab are trapped, Escape
closes, focus returns to the trigger. Password fields have show/hide buttons with names and `aria-pressed`.
Form errors are tied to fields with `aria-describedby`; page-level errors use `role="alert"`.

## Not verified

- A real screen reader (VoiceOver, TalkBack, NVDA); axe finds roughly a third of possible problems at most.
- Real touch devices; widths were emulated in Chromium.
- Drag-and-drop on the board has a keyboard alternative (the "Move to stage" select on every card) but it was
  not tested with assistive technology.
- Text zoom to 200% and Windows high-contrast mode.
