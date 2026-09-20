---
name: AssemblyLab
description: Browser-based 8086 teaching workspace with step-through machine visualization.
colors:
  signal-blue: "#3b82f6"
  signal-deep: "#2563eb"
  cta-indigo: "#4f46e5"
  ink: "#0f172a"
  ink-2: "#334155"
  muted: "#64748b"
  paper: "#f8fafc"
  surface: "#ffffff"
  surface-2: "#f1f5f9"
  border: "#e2e8f0"
  border-strong: "#cbd5e1"
  code-bg: "#0b0f1a"
  code-panel: "#0d1322"
  machine-room: "#090d16"
  pass: "#16a34a"
  fail: "#dc2626"
  warn: "#d97706"
typography:
  display:
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "clamp(34px, 4.4vw, 58px)"
    fontWeight: 800
    lineHeight: 1.06
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "clamp(26px, 3.2vw, 36px)"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "0.12em"
  mono:
    fontFamily: "'JetBrains Mono', ui-monospace, Consolas, monospace"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1.6
rounded:
  btn: "8px"
  input: "10px"
  card: "12px"
  panel: "16px"
  hero: "20px"
  pill: "999px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
  shell-x: "clamp(20px, 5vw, 80px)"
  shell-max: "1200px"
components:
  button-primary:
    backgroundColor: "{colors.signal-blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.btn}"
    padding: "12px 22px"
  button-primary-hover:
    backgroundColor: "{colors.signal-deep}"
    textColor: "{colors.surface}"
    rounded: "{rounded.btn}"
    padding: "12px 22px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.btn}"
    padding: "12px 22px"
  button-ghost-light:
    backgroundColor: "rgba(255, 255, 255, 0.12)"
    textColor: "#ffffff"
    rounded: "{rounded.btn}"
    padding: "12px 22px"
  input-default:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.input}"
    padding: "10px 12px"
  card-feature:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "24px 22px"
  metric-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "18px"
---

# Design System: AssemblyLab

## Overview

**Creative North Star: "The Machine Room"**

AssemblyLab looks like a teaching instrument, not a marketing site that happens to contain an emulator. Light paper workspaces carry lessons, quizzes, and dashboards; deep navy machine surfaces carry code, registers, and flags. The contrast is the pedagogy: the computer sits in the middle of the room, lit, while everything around it stays quiet so students can read state at a glance.

The voice is clear and steady. Plain-language coursework diction, scannable panels, and precise focus treatments do the guidance work — there is no decorative chrome competing with machine output. Motion is restrained and instructional: small rises, short hovers, and a single stepping rhythm in the hero demo. Accounts are provisioned by the institution and the emulator runs without one; the system never advertises public sign-up.

Emulator Operate fork (blessed): `public/emulator.html` intentionally keeps its neutral flat-light workspace instead of the navy Machine Room. Paper chrome, gray darks, black VGA, Inter in the workspace, and CodeMirror eclipse are an eye-strain decision for hour-long labs. See Colors / Typography / Components for the exact allowlist. Do not migrate the emulator to navy without a new user decision.

**Key Characteristics:**
- Machine-first contrast: luminous code navy against calm slate paper.
- Emulator exception: flat-light Operate workspace for long labs (see Emulator Operate Fork).
- Quiet and precise controls with exact 8–12px radii and visible focus rings.
- Softly layered surfaces: persistent soft lift plus hover response, never flat noise nor heavy glass.
- Tabular, mono-anchored machine text so numbers never jitter while stepping.

## Colors

One instructional blue on a slate paper system, with deep navy reserved for the machine and closed green/amber/red semantics for grading.

### Primary
- **Signal Blue** (#3b82f6): Default action fill — primary buttons, links on hover, live accents. Always paired with white text.
- **Signal Deep** (#2563eb): Hover, active, and dashboard accent — button hover fill, nav active tint, focus borders, CTA gradient start.
- **CTA Indigo** (#4f46e5): Gradient terminus only — CTA panels and hero actions blending from Signal Deep (135deg). Never used as flat text.

### Neutral
- **Paper** (#f8fafc): Page ground for landing, dashboards, and quiz shells.
- **Surface** (#ffffff): Cards, panels, inputs, and headers resting on Paper.
- **Wash** (#f1f5f9): Hover fills, icon wells, and secondary nav backgrounds.
- **Ink** (#0f172a): Headings, body copy on light, and primary text.
- **Ink Secondary** (#334155): Supporting copy one step below headings.
- **Muted Slate** (#64748b): Eyebrows, helper copy, placeholders, and spec keys.
- **Hairline** (#e2e8f0): Default 1px borders on cards, inputs, and dividers.
- **Strong Hairline** (#cbd5e1): Emphasized borders — secondary buttons and hover states.
- **Machine Room** (#090d16): Hero ground and footer ground that frames the emulator.
- **Code Void** (#0b0f1a): Emulator and demo panel ground for maximum register contrast.
- **Code Panel** (#0d1322): Nested code surfaces — demo bar, flag wells, and provision panels.
- **Pass Green** (#16a34a): Correct, passing, and live-safe semantics only.
- **Fail Red** (#dc2626): Errors, failing grades, and urgent timer states only.
- **Caution Amber** (#d97706): Pending, medium difficulty, and warning semantics only.

### Emulator Operate Fork (blessed, intentional)

`public/emulator.html` is a blessed flat-light Operate fork. It keeps neutral paper chrome and gray darks for eye-strain over hour-long labs — not navy Machine Room. Global palette stays canonical; these are scoped exemptions, allowlisted in `.impeccable/emulator-fork.sidecar.md` plus `.impeccable/design.json` tonal ramps and detector ignores.

- **Paper chrome (canonical):** Page `#f1f5f9`, Surface `#ffffff`, Soft `#f8fafc`, Border `#dbe3ef`. Flat surfaces, no gradient washes.
- **Gray darks (scoped):** `#16181b` (app ground), `#24272b` (editor ground in dark-mode), `#1a1c1f` / `rgb(26, 28, 31)` (console ground). Solid grays with no blue tint, per the One Glow Rule.
- **Scrollbar grays (scoped):** `rgb(28, 30, 34)` track, `#3d4045` thumb, `rgba(35, 38, 41, 0.62)` example fill. Match the editor, not the brand.
- **Black VGA (scoped):** `#000000` / `#000` screen ground with CGA palette cells. True black is required for contrast against phosphor colors; never lift to navy.
- **Syntax-highlight hues (scoped editor exemptions):** `#059669` number, `#999999` / `#999` comment, `#0891b2` directive, `#06b6d4` directive dark, `#34d399` number dark and terminal green, `#6b7280` comment dark, `#92400e` executing gutter, `#a78bfa` tutor rotating, `#fb923c` example hover, `rgba(249, 115, 22, 0.1)` example hover wash, `#e8f8ef` number highlight wash, `#fff7ed` / `#9a3412` / `#fdba74` concept chips, `rgba(234, 179, 8, 0.16)` waiting wash, `rgba(219, 227, 239, 0.72)` layout gap. Legibility tokens for code reading, not brand accents.
- **Tight highlight radii (scoped):** `3px` instruction/register/number highlights, `4px` kbd and settings inputs. Small inline washes stay tight so code lines never reflow.

### Named Rules
**The Signal Rarity Rule.** Signal Blue marks what can be acted on or what just changed — buttons, focus, live register flashes. Body copy, borders, and chrome stay slate.
**The Machine Legibility Rule.** Code, registers, and flags always render light-on-navy at 12–13px mono or heavier; never place muted slate text on a dark machine surface below 13px without white uplift.

## Typography

**Display Font:** Plus Jakarta Sans (with system-ui, Segoe UI fallback)
**Body Font:** Plus Jakarta Sans (with system-ui, Segoe UI fallback)
**Label/Mono Font:** JetBrains Mono (with ui-monospace, Consolas fallback; DM Mono appears only in admin import code)

**Character:** Geometric-humanist sans for instruction paired with a technical mono for the machine. Sans explains; mono proves. Headings track tight, body stays open, and every number that updates live sets tabular.

Emulator workspace (blessed): Inter carries workspace chrome, buttons, and tabs in `public/emulator.html` for hour-long lab readability; JetBrains Mono carries machine values, code, and statusbar; CodeMirror eclipse theme carries the editor. Inter-in-workspace is intentional and exempted from `design-system-font` / `overused-font` drift. Font Awesome 6 Free is icons-only, never body copy.

### Hierarchy
- **Display** (800, clamp(34px, 4.4vw, 58px), 1.06, -0.02em): Hero headlines only — landing and access heroes, one per viewport.
- **Headline** (800, clamp(26px, 3.2vw, 36px), 1.15, -0.02em): Section titles — features, how-access-works, dashboard headings.
- **Title** (700, 16px, 1.35): Card and panel titles — feature names, quiz names clamped to two lines, step headings.
- **Body** (400, 16px, 1.65): Instructional copy — ledes, step descriptions, max 52–60ch in heroes and 60–70ch in library headers.
- **Label** (700, 12px, 0.12em uppercase): Eyebrows, group captions (Registers, Flags), pills, and table headers.
- **Mono** (500, 12.5px, 1.6): Machine truth — code lines, register values, spec values, step numbers, and quiz countdowns with tabular numerals.

### Named Rules
**The Sans Explains, Mono Proves Rule.** Any value the machine produced (register, flag, IP, spec, timer) sets in JetBrains Mono; everything a teacher wrote sets in Plus Jakarta Sans.
**The Tight Head, Open Body Rule.** Headings never exceed 1.15 line-height with negative tracking; body never goes below 1.6.
**The Emulator Workspace Rule.** In `public/emulator.html` only, Inter may carry workspace chrome and CodeMirror eclipse may carry the editor; machine values stay JetBrains Mono tabular. Do not flag Inter-in-workspace as drift.

## Layout

A centered shell with section-stacked marketing pages and two-column workspace grids, collapsing to single column on phones.

The shell caps at 1200px (1320px above 1440px viewports) with fluid gutters of clamp(20px, 5vw, 80px). Nav locks at 64px (58px on phones). Marketing rhythm: features in 4 columns, steps in 3 columns, about in 1fr / 0.85fr split. Workspaces: dashboard metrics in 3 columns, content in 1.15fr / 0.85fr, lesson and quiz libraries as wrapping card grids of 5 / 4 / 3 / 2 / 1 columns (1500 / 1200 / 900 / 640 breakpoints), identical on the teacher and student sides; the student home library rail is the carousel exception. Sidebar shells run 76px collapsed / 280px expanded (admin 248px), turning into a 280px off-canvas drawer at or below 768px. Density is compact but breathable: 8–12px inner gaps, 14–22px card padding, 18–32px section gaps, 64–110px marketing section padding. Breakpoints observed: 420px, 560–640px, 768px, 860–1024px, 1440px.

## Elevation & Depth

Softly layered, not flat and not lifted-for-show: every panel rests on a persistent soft shadow, hover adds a small rise, and only the dark machine panels carry a deep ambient glow.

### Shadow Vocabulary
- **Lift** (`box-shadow: 0 22px 50px rgba(15, 23, 42, 0.08)`): Default rest elevation for stat, panel, and dashboard cards.
- **Card hover** (`box-shadow: 0 16px 32px -12px rgba(15, 23, 42, 0.18)`): Feature and library cards rising 4–5px on hover.
- **Quiz rest / pop** (`box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05)` / `box-shadow: 0 10px 28px rgba(15, 23, 42, 0.10)`): Dense quiz surfaces that stay near-flat until hover or modal.
- **Machine glow** (`box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 50px rgba(59, 130, 246, 0.2)`): Hero demo panel only — the single deep elevation in the system.
- **Modal** (`box-shadow: 0 30px 60px rgba(15, 23, 42, 0.2)`): Dialogs and toasts above all layers with a 4px backdrop blur.

### Named Rules
**The Layering Is Structure Rule.** If two panels overlap in meaning (metric over list, dialog over page), separation comes from Lift plus a hairline border — never from a heavier shadow alone.
**The One Glow Rule.** Ambient blue glow belongs to the machine panel exclusively; light surfaces never glow.

## Shapes

Quiet geometry: small exact radii, 1px hairlines, and pills reserved for status — never for containers.

Buttons use gently squared corners (8px); inputs sit one step rounder (10px); feature and quiz cards use softly curved edges (12px); dashboard panels and quiz shells use open corners (16px); heroes, modals, and stat shells use broad corners (20px). Status is the only pill language (999px) — grade chips, difficulty badges, step numbers, queue tabs, and live dots. Avatars are full circles (50% / 999px); logo chips are small squares (8–10px). Borders are uniform 1px hairlines (Hairline, Strong Hairline on emphasis); dashed borders mean droppable or empty (import drop zone, empty illustration, unattempted accuracy bar). No clipping tricks beyond the quiz-cover dot grid masked at 115deg and the hero grid masked radially.

## Components

### Buttons
Quiet and precise press targets with a 1px lift on hover and a blue ring on keyboard focus.
- **Shape:** Gently squared corners (8px radius), 1px transparent or hairline border.
- **Primary:** Signal Blue fill (#3b82f6) with white text, padding 12px 22px (compact 9px 16px at 13px), min-height 44px (38px compact).
- **Hover / Focus:** Deepen to Signal Deep (#2563eb) and rise 1–2px; focus-visible shows a 2px Signal Blue ring offset 2px.
- **Secondary / Ghost / Tertiary:** Secondary is Surface fill with Strong Hairline border and Ink text, border shifting to Signal Blue on hover; on-dark ghost is translucent white (rgba(255,255,255,0.06–0.12)) with white text; white variant is pure white with deep-blue text for use on CTA gradients.

### Cards / Containers
Softly layered paper containers that lift slightly on hover; the machine panel is the dark exception.
- **Corner Style:** Feature and quiz cards 12px; dashboard panels 16px; heroes and modals 20px.
- **Background:** Surface (#ffffff) on Paper (#f8fafc); muted panels tint toward Wash (#f1f5f9) or accent-wash.
- **Shadow Strategy:** Lift at rest; Card hover on interaction; Machine glow for the emulator demo only.
- **Border:** 1px Hairline (#e2e8f0), shifting toward Signal at 30–45% mix on hover.
- **Internal Padding:** Feature 24px 22px; dashboard panel 18–20px; quiz body 12px 14px; hero 22–28px.

### Inputs / Fields
Paper fields with hairline borders that announce focus with a blue ring, never with placeholder color alone.
- **Style:** Surface fill, 1px Hairline border, gently rounded corners (10px radius), 10–11px vertical padding, min-height 42px on quiz search and join fields.
- **Focus:** Border shifts to Signal accent with a 3px accent-wash ring (22–24% accent mix); no outline removal without replacement.
- **Error / Disabled:** Disabled fills toward border-wash with Muted text; errors use Fail Red text on tinted red ground with matching border.

### Navigation
Blurred sticky bars on landing, tinted active pills in workspaces, icon rails that expand without reflow.
- **Style:** Landing header is blurred Paper (85% opacity, 12px blur) with 64px height; dashboard topbar is blurred Surface (90%, 7px blur); sidebar is near-solid Surface (92–96%) with a hairline edge.
- **Typography:** Nav links 14px at 500–600 weight in Muted; active links shift to Signal accent on a 10–16% accent wash.
- **States:** Hover fills Wash; active adds accent text plus wash ground; admin active tab adds a 3px white inset bar with blue gradient fill.
- **Mobile:** Below 768px all sidebars become a 280px off-canvas drawer with dimmed backdrop; landing collapses to burger plus slide-in menu.

### Chips
Pills carry status, never layout — small, uppercase or bold, always paired with an icon or count.
- **Style:** Pill shape (999px radius), 11–12px bold type, accent-wash ground with Signal text for neutral; green (#dcfce7 / #166534), red (#fee2e2 / #991b1b), amber (#ffedd5 / #9a3412) grounds for pass, fail, and pending.
- **State:** Selected tabs fill with Signal gradient and white text; unselected stay transparent with hairline border and Muted text; live pills add a 7px pulsing dot.

### Emulator Demo Panel (signature)
The luminous machine vignette: a dark code window with live register and flag wells.
- A 12px rounded Code Void panel with traffic dots, filename, split code/state body, and IP/status footer; registers set in 12px mono with right-aligned hex splits; flags as four (two on phones) mini wells that outline blue when set; the active code line shows a blue left border on a 10% blue wash with white text.

### Emulator Workspace (blessed fork)
The hour-long lab bench in `public/emulator.html`: flat-light paper panels, gray darks in dark-mode, black VGA, CodeMirror eclipse editor. No visuals change under this blessing — documentation only.
- **Shape:** Workspace buttons 8px, editor 8px, inline code highlights 3px, kbd and settings inputs 4px, tutor and examples sheets 14px. Tight radii are scoped exemptions; detector `design-system-radius` 3px and 4px are allowlisted for this file.
- **Editor:** CodeMirror eclipse, JetBrains Mono 13px at 1.6, gutters on panel, focus ring blue. Syntax hues in Colors above are scoped exemptions.
- **Console:** `#1a1c1f` terminal with `#34d399` output text, `#000000` VGA screen, 8px cards. Black console is intentional for phosphor contrast.
- **Empty states:** CPU, Steps, and Output wells teach first-run with clear-and-steady copy and one-click Load example and Step once actions; default MOV/ADD scaffold is preserved.

## Do's and Don'ts

Concrete guardrails from the shipped implementation and the Machine Room world. Lead each with Do or Don't; exact values only where established.

### Do:
- **Do** keep machine output light-on-navy (white on #0b0f1a / #0d1322) with JetBrains Mono and tabular numerals so stepping never reflows.
- **Do** use Signal Blue only for actions, focus, and live change; let slate borders and Wash fills carry structure everywhere else.
- **Do** preserve the shell (max 1200px, gutters clamp(20px, 5vw, 80px)) and collapse 4→2→1 column grids at 1024px and 560px.
- **Do** show keyboard focus with a 2px Signal ring offset 2px on every button, link, input, and card-link.
- **Do** respect reduced motion: disable reveals, rises, shimmer, and glow transitions under prefers-reduced-motion.
- **Do** keep `public/emulator.html` on its blessed flat-light Operate fork (paper chrome, gray darks #16181b / #24272b / #1a1c1f, black VGA, Inter workspace, CodeMirror eclipse) for eye-strain over hour-long labs; editor syntax hues, black console, 3px and 4px highlight radii, and Inter-in-workspace are scoped exemptions recorded in `.impeccable/emulator-fork.sidecar.md`.

### Don't:
- **Don't** place muted slate copy on dark machine surfaces or dim register values below white/#e2e8f0 — machine legibility outranks decoration.
- **Don't** introduce new accent hues beyond Signal Blue plus pass/fail/amber status; covers and icons tint within those families.
- **Don't** use heavy blur or glass outside sticky headers and the quiz cockpit topbar — workspace surfaces stay solid and scannable.
- **Don't** turn containers into pills or add glows to light cards; pills are for status chips and tabs, glow is for the machine panel alone.
- **Don't** add a public sign-up form or promise unshipped testimonials, pricing, or benchmarks — access is institution-provisioned by design.
- **Don't** migrate `public/emulator.html` to navy Machine Room or flag its scoped editor tokens as drift without a new user decision — the flat-light fork is blessed.
