# Fix patterns

## Contents
Principles · Images · Names for controls · Forms and errors · Clickable divs · Focus visibility and obscuring · Skip link and landmarks · Dialogs · Disclosure and menus · Status messages · Route changes (SPA) · Contrast, reflow, spacing, targets · 2.2 additions · Framework notes

## Principles
1. Native element first. `<button>`, `<a href>`, `<input>`, `<select>`, `<dialog>`, `<details>` bring keyboard and screen-reader behaviour for free.
2. Adding a `role` is a promise to implement its keyboard behaviour (see the WAI-ARIA Authoring Practices).
3. Fix the shared component, not each instance.
4. Prefer the project's accessible primitives (its design system, Radix, React Aria, Angular CDK, Headless UI) if already installed. Ask before adding a dependency.
5. Never silence a rule with `aria-hidden`, empty labels or `tabindex="-1"` on things users need.

## Images
- Informative: `<img src="chart.png" alt="Sales rose 20% from 2024 to 2025">`
- Decorative: `<img src="swirl.png" alt="">`
- Image as the only link content: alt describes the destination (`alt="Acme home"`).
- Icon beside text: `<svg aria-hidden="true" focusable="false">`.
- Meaningful standalone SVG: `<svg role="img" aria-label="Warning">`.

## Names for controls
```html
<button type="button" aria-label="Close"><svg aria-hidden="true">…</svg></button>
```
If there is visible text, the accessible name must contain it (2.5.3). Distinguish repeated links with hidden text or `aria-describedby`.

## Forms and errors
```html
<label for="email">Email (required)</label>
<input id="email" name="email" type="email" autocomplete="email" required
       aria-invalid="true" aria-describedby="email-err">
<p id="email-err">Enter an email address like name@example.com.</p>
```
Set `aria-invalid` only while invalid. On failed submit, move focus to the first invalid field or to an error summary. A placeholder is not a label. Group radios and checkboxes in `<fieldset><legend>`.

## Clickable divs
```html
<!-- before --> <div class="btn" onclick="save()">Save</div>
<!-- after  --> <button type="button" class="btn" onclick="save()">Save</button>
```
Reset button styles in CSS rather than keeping the div. Navigation uses `<a href>`.

## Focus visibility and obscuring
```css
:focus-visible { outline: 3px solid #1a5fb4; outline-offset: 2px; }
/* sticky header of 64px */
html { scroll-padding-top: 72px; }
```
Remove `outline: none` unless an equally clear replacement exists. The indicator needs 3:1 against its surroundings.

## Skip link and landmarks
```html
<a class="skip" href="#main">Skip to main content</a>
<header>…</header><nav aria-label="Main">…</nav>
<main id="main" tabindex="-1">…</main>
```
```css
.skip { position: absolute; left: -999px; }
.skip:focus { left: 8px; top: 8px; z-index: 1000; background: #fff; padding: 8px; }
```

## Dialogs
```html
<dialog aria-labelledby="t"><h2 id="t">Delete file?</h2>…</dialog>
```
Open with `showModal()`: it makes the rest inert and handles Escape. Verify focus returns to the trigger on close.

## Disclosure and menus
```html
<button type="button" aria-expanded="false" aria-controls="m">Products</button>
<ul id="m" hidden>…</ul>
```
Toggle `aria-expanded` and `hidden` together; close on Escape. Site navigation is a list of links with disclosure buttons, not `role="menu"`.

## Status messages
```html
<div role="status" id="live"></div>
```
The region must exist before text is inserted. Use `role="alert"` only for urgent errors.

## Route changes (SPA)
Update `document.title` and move focus to the new page's `<h1>` (`tabindex="-1"`).

## Contrast, reflow, spacing, targets
- Contrast: use `scripts/contrast.mjs`; change design tokens or variables rather than single rules. Brand colour changes go to "Needs your decision".
- Reflow: replace fixed widths with `max-width: 100%`, allow flex wrap, give wide tables their own scroll container with `tabindex="0"` and a label.
- Text spacing: use `min-height` instead of `height` on text containers.
- Targets: `min-width: 24px; min-height: 24px;` (44px is a comfortable choice).
- Motion: honour `@media (prefers-reduced-motion: reduce)`.
- Zoom: remove `user-scalable=no` and `maximum-scale=1`.

## 2.2 additions
- Dragging (2.5.7): add "Move up / Move down" buttons beside drag handles; sliders accept clicks.
- Authentication (3.3.8): do not block paste; use `autocomplete="current-password"` and `one-time-code`; offer a non-puzzle alternative to CAPTCHA.
- Redundant entry (3.3.7): prefill, or offer "Same as shipping address".
- Consistent help (3.2.6): put contact or help links in the shared layout.

## Framework notes
- **React / Next.js**: `htmlFor`, `useId()` for label ids, `aria-*` stay hyphenated, fragments to avoid breaking lists and tables, `<html lang>` in the root layout. `eslint-plugin-jsx-a11y` catches regressions.
- **Angular**: bind with `[attr.aria-expanded]="open"`; CDK `cdkTrapFocus`, `LiveAnnouncer`, `FocusMonitor`; set titles through route `title`. Template accessibility lint rules ship with `angular-eslint`.
- **Vue / Nuxt**: `:aria-expanded="open"`; move focus in a router `afterEach` hook; `eslint-plugin-vuejs-accessibility`.
- **Server templates** (Razor, Django, PHP): fix in layouts and partials; make sure form helpers emit `label for` and error ids.
