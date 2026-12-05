# WCAG 2.2 Level A and AA checklist

55 success criteria (31 A, 24 AA). **Auto**: the scanner finds most common failures, though a clean scan is still not a pass. **Assisted**: the scanner finds some, judgement needed. **Manual**: check yourself.

Marks: † added in 2.1. ‡ added in 2.2 (not part of the 2.1 AA that the ADA Title II rule cites). 4.1.1 Parsing is obsolete in 2.2; do not report it.

## Contents
1. Perceivable
2. Operable
3. Understandable
4. Robust

## 1. Perceivable

| SC | Name | Level | Method | What to check |
|---|---|---|---|---|
| 1.1.1 | Non-text Content | A | Assisted | Images, icons, charts have equivalent text; decorative ones are hidden (`alt=""`) |
| 1.2.1 | Audio-only and Video-only (Prerecorded) | A | Manual | Transcript or alternative |
| 1.2.2 | Captions (Prerecorded) | A | Assisted | Accurate synchronised captions |
| 1.2.3 | Audio Description or Media Alternative | A | Manual | Visual information available non-visually |
| 1.2.4 | Captions (Live) | AA | Manual | Live audio is captioned |
| 1.2.5 | Audio Description (Prerecorded) | AA | Manual | Audio description provided |
| 1.3.1 | Info and Relationships | A | Assisted | Real headings, lists, tables with headers, labelled fields and groups, landmarks |
| 1.3.2 | Meaningful Sequence | A | Manual | DOM order matches reading order; check CSS `order`, absolute positioning |
| 1.3.3 | Sensory Characteristics | A | Manual | Instructions do not rely only on shape, position, colour or sound |
| 1.3.4 † | Orientation | AA | Assisted | Not locked to portrait or landscape |
| 1.3.5 † | Identify Input Purpose | AA | Assisted | Personal-data fields have correct `autocomplete` |
| 1.4.1 | Use of Color | A | Assisted | Colour is not the only cue (links in text, errors, chart series) |
| 1.4.2 | Audio Control | A | Assisted | Autoplaying audio over 3s can be stopped |
| 1.4.3 | Contrast (Minimum) | AA | Auto | 4.5:1; 3:1 for large text (24px, or 18.66px bold). Check text on images and hover states by hand |
| 1.4.4 | Resize Text | AA | Assisted | Usable at 200% zoom; viewport meta does not block zoom |
| 1.4.5 | Images of Text | AA | Manual | Real text, except logos |
| 1.4.10 † | Reflow | AA | Assisted | No two-direction scrolling at 320 CSS px; no lost content |
| 1.4.11 † | Non-text Contrast | AA | Manual | 3:1 for control boundaries, states, focus indicators, meaningful graphics |
| 1.4.12 † | Text Spacing | AA | Assisted | No loss when spacing is increased |
| 1.4.13 † | Content on Hover or Focus | AA | Manual | Tooltips and popovers are dismissible, hoverable and persistent |

## 2. Operable

| SC | Name | Level | Method | What to check |
|---|---|---|---|---|
| 2.1.1 | Keyboard | A | Assisted | Everything works by keyboard, including menus, dialogs, custom widgets |
| 2.1.2 | No Keyboard Trap | A | Assisted | Focus can always leave |
| 2.1.4 † | Character Key Shortcuts | A | Manual | Single-key shortcuts can be turned off, remapped or need focus |
| 2.2.1 | Timing Adjustable | A | Assisted | Time limits and session expiry can be extended |
| 2.2.2 | Pause, Stop, Hide | A | Manual | Carousels, animation, auto-updating content can be paused |
| 2.3.1 | Three Flashes or Below Threshold | A | Manual | Nothing flashes more than 3 times a second |
| 2.4.1 | Bypass Blocks | A | Assisted | Skip link or proper landmarks and headings |
| 2.4.2 | Page Titled | A | Assisted | Descriptive, unique titles, updated on client-side route changes |
| 2.4.3 | Focus Order | A | Manual | Logical order; focus moves into dialogs and returns on close |
| 2.4.4 | Link Purpose (In Context) | A | Assisted | No bare "click here" or "read more" without context |
| 2.4.5 | Multiple Ways | AA | Manual | At least two ways to find pages (nav, search, sitemap) |
| 2.4.6 | Headings and Labels | AA | Manual | They describe their topic or purpose |
| 2.4.7 | Focus Visible | AA | Assisted | Visible keyboard focus everywhere |
| 2.4.11 ‡ | Focus Not Obscured (Minimum) | AA | Assisted | Focused item not entirely hidden by sticky or overlay content |
| 2.5.1 † | Pointer Gestures | A | Manual | Multipoint or path gestures have a single-pointer alternative |
| 2.5.2 † | Pointer Cancellation | A | Manual | Actions fire on up-event or can be aborted or undone |
| 2.5.3 † | Label in Name | A | Assisted | Accessible name contains the visible label |
| 2.5.4 † | Motion Actuation | A | Manual | Shake or tilt features have UI alternatives and can be disabled |
| 2.5.7 ‡ | Dragging Movements | AA | Manual | Drag actions have a click or tap alternative |
| 2.5.8 ‡ | Target Size (Minimum) | AA | Auto | Targets at least 24×24 CSS px, or adequately spaced, with listed exceptions |

## 3. Understandable

| SC | Name | Level | Method | What to check |
|---|---|---|---|---|
| 3.1.1 | Language of Page | A | Auto | Valid `lang` on `<html>` |
| 3.1.2 | Language of Parts | AA | Assisted | Passages in other languages marked |
| 3.2.1 | On Focus | A | Manual | Focus alone does not change context |
| 3.2.2 | On Input | A | Manual | Changing a value does not unexpectedly navigate or submit |
| 3.2.3 | Consistent Navigation | AA | Manual | Same relative order across pages |
| 3.2.4 | Consistent Identification | AA | Manual | Same function, same name |
| 3.2.6 ‡ | Consistent Help | A | Manual | Help mechanisms appear in a consistent place |
| 3.3.1 | Error Identification | A | Manual | Errors identified and described in text, tied to the field |
| 3.3.2 | Labels or Instructions | A | Assisted | Required formats and fields explained |
| 3.3.3 | Error Suggestion | AA | Manual | Suggest how to correct |
| 3.3.4 | Error Prevention (Legal, Financial, Data) | AA | Manual | Reversible, checked or confirmed |
| 3.3.7 ‡ | Redundant Entry | A | Manual | Do not ask for the same data twice in one process |
| 3.3.8 ‡ | Accessible Authentication (Minimum) | AA | Manual | No memory or puzzle test without an alternative; allow paste and password managers |

## 4. Robust

| SC | Name | Level | Method | What to check |
|---|---|---|---|---|
| 4.1.2 | Name, Role, Value | A | Assisted | Controls expose name, role and state (`aria-expanded`, `aria-selected`) |
| 4.1.3 † | Status Messages | AA | Manual | Toasts, result counts, loading and success messages are announced via live regions |
