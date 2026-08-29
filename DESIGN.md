# Tuckit Society Dashboard — design notes

> The previous version of this file was a scraped token set from Cursor's **marketing site** —
> cream canvas, magazine-weight display, hairline-only depth, one scarce accent. Those are the right
> rules for a page that is read once. They are close to the opposite of what an operations console
> needs, and the build broke that spec's own "Don't" list on nearly every screen. This replaces it
> with what is actually implemented.

**Still open:** whether a Tuckit-wide design system exists across the Company Dashboard, Consumer
App and Delivery Agent App. Per §5.1 of the master reference ("extend existing surfaces before
building new ones"), that should govern the visual language here too. If one exists, this file
should be reconciled against it rather than the other way round.

---

## Who this is for

| | Society admin | Security |
|---|---|---|
| Device | Laptop, a few times a week | Phone, on shift, one-handed |
| Job | Verify residents, keep lockers free, answer to the RWA committee | Know pod status, open a locker for someone standing in front of them |
| Surface | Full console, 8 sections | `Gate console` — three actions and a pod list |

The security role is not a filtered version of the admin console. It is its own overview
(`views/overview.js → guardConsole`) and its own nav set. Everything else is permission-gated in
`store.js → PERMISSIONS`.

---

## Colour

Defined in `styles/tokens.css`. Two rules:

**Every text token passes WCAG AA on the surface it sits on.** The previous `--color-muted`
measured 3.94:1 on `canvas-soft` and `--color-muted-soft` measured 2.55:1, and both carried 11–13px
text throughout the product.

**One meaning per colour.** Status colours share the warm temperature of the ground rather than
being a cool Tailwind set pasted onto a cream base, and "occupied" is neutral because a locker in
use is a normal state, not a noteworthy one. That is also why blue no longer means three different
things — blue is no longer a status colour at all.

| Token | Meaning |
|---|---|
| `--ready` green | Free locker, healthy pod, resolved |
| `--neutral` stone | In use. Normal. Nothing to do. |
| `--attention` amber | Overdue, needs a person |
| `--open` orange | Door ajar — physically insecure right now |
| `--critical` red | Out of service, offline, breached target |
| `--dark` slate | No signal / unknown |
| `--brand` `#d94413` | Primary action only. Deepened from `#f54e00`, which failed AA for white button labels. |

**Colour is never the only signal.** Every status pill carries a glyph (`○ ● ! ◐ ×`) so state
survives colour-blindness and a sunlit phone screen at a gate.

## Type

Inter for everything, JetBrains Mono for IDs, timestamps, counts and anything that lines up in a
column (`font-variant-numeric: tabular-nums`). Scale in `tokens.css`; semantic classes (`.t-page`,
`.t-card`, `.t-label`, `.t-sub`) in `base.css`.

Headings are 600, not 400. The "display stays at weight 400, magazine voice" rule made every
operational number soft, which is the wrong trade for a screen that gets scanned.

## Depth

Shadows are allowed, but only where something genuinely floats: dialogs, drawers, toasts, and the
lift on a hover-able locker. Flat surfaces stay flat with a hairline. The old spec banned shadows
and then used them on four components anyway.

## Focus

One ring (`--focus`), applied through `:focus-visible`, never removed. `outline: none` without a
replacement does not appear anywhere in this codebase.

---

## Components

`styles/components.css` is the component layer. **If a view needs a style, it belongs there first.**
The audited build had roughly 200 inline `style` attributes and no reusable pieces, so two screens
showing the same thing never looked the same and a token change couldn't reach the inline hex.

`scripts/ui/components.js` holds the render functions: `stat`, `card`, `panel`, `table`, `pill`,
`banner`, `empty`, `activityFeed`, `lockerGrid`, `barChart`, `capacityBars`, `kv`.

### Status vocabulary — one name per state

`LOCKER_STATE` in `ui/components.js` is the only place these are named. The audited build used
seven different words for one state across five screens (Jammed / Solenoid Fault / ERR-402 /
Offline / Hardware Fault / Hardware Diagnostic Alarm / JAMMED (Error 402)).

`Free` · `In use` · `Overdue` · `Door open` · `Out of service`

### Locker grid

Renders the pod's real `layout.rows × layout.cols`, so A08 on screen is A08 on the wall. The old
grid was `auto-fill` and reflowed with the browser window — a physical metaphor that lied. Below
720px it stops pretending to be a wall and becomes a list.

### Charts

Charts read from stored daily records. Nothing is generated at render time — the previous uptime
chart was `Math.random()` and re-rolled its shape on every tab switch, on a surface §4.1 justifies
as *evidence for the RWA committee*. Anything sourced from the sample dataset rather than a live
pod carries a `demoDataNote()`.

---

## Writing

- Say what happens, in the words the user would use. "Open a locker", not "Execute remote unlock".
- No jargon the reader doesn't already own: no *solenoid*, no *flat mapping provisioned*, no *ERR-402*.
- Never claim delivery you can't verify. "Reminder sent" — not "Push notifications queued".
- Errors say what's wrong **and** what to do: *"A-402 is already linked to Aarav Sharma."*
- Never invite personal ID numbers into a free-text field. The old unlock form's placeholder read
  `e.g. Verified resident Aadhaar` — into a log every staff account can read.
- Empty states say what would appear here and how to make it appear.

## Accessibility

- Navigation is a real `role="tablist"` of `<button>`s with arrow-key movement. The old nav was
  `<a onclick>` with no `href` — not focusable, so the entire primary navigation was unreachable
  by keyboard.
- Lockers are buttons with a full `aria-label`, not `<div onclick>`.
- Modals and the drawer are native `<dialog>`, so Escape, focus containment and an inert background
  come for free. The old drawer was a div: no Escape, no focus trap, permanently in the a11y tree.
- Wide content scrolls inside its own container. The page body never scrolls sideways.
- `prefers-reduced-motion` is honoured.

## Security

`lib/dom.js` — `esc()` on every interpolation, and `data-action` + one delegated listener instead of
inline `onclick`. This closes both the XSS path through CSV import **and** the bug where an
apostrophe in a name (`Fatima D'Souza`) produced a syntax error that silently killed that row's
actions.
