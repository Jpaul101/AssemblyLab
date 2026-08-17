## Why the mobile UI is broken (root causes found)

The viewport meta tag is fine everywhere. The real problems:

1. **`login.html:23` — `.container { width: 1000px }` with zero media queries.** The login card is a fixed 1000px wide on a ~390px phone. Register got a mobile fix (`register.html:46`); login never did.
2. **`shared-sidebar.css:90-101` — the systemic killer.** It forces `grid-template-columns: 76px/280px minmax(0,1fr) !important` on every dashboard shell at **every** screen width. This defeats the mobile rules in `dashboard.css:1355` (which are non-important), so student/professor dashboards, lessons, and quizzes keep a sidebar column that eats the phone screen. Worse, `shared-sidebar.js:302-317` restores a persisted "expanded" preference, giving a 280px sidebar on a 390px screen (~90px of content).
3. **Wrong breakpoints.** Dashboards only adapt below **420px** (`dashboard.css:1309`) — most phones are 390-430 CSS px, so nearly all phones and tablets get the full desktop layout. `teacherQuiz-create.html` has no breakpoints at all.
4. **Landing page** (`landingpage.css`): navbar `padding: 20px 80px` with a non-wrapping 6-item nav, hero `padding: 100px 80px`, 64px headline, and a fixed `width: 420px` code card. Its lone 900px query only flips flex directions.
5. **Assorted overflow:** `min-width: 400px` emulator modals (`emulator.html:1038`), `minmax(320px,1fr)` quiz grid (`studentQuiz.html:273`), `white-space: nowrap` + an `overflow-x: hidden !important` band-aid (`teacherQuiz-create.html:35`), and a bare `1fr` grid track (`dashboard.css:351`) that lets wide content blow out the layout.

## Fix plan

**1. Mobile drawer for the shared sidebar (fixes all dashboard/lesson/quiz pages at once)**
- Scope the four `!important` grid-column rules in `shared-sidebar.css` (lines ~93-101 and the repeats at ~308-311) inside `@media (min-width: 769px)`.
- Add a `@media (max-width: 768px)` block: app wrappers go single-column; `.student-sidebar` becomes a fixed off-canvas drawer (translateX(-100%), width 280px / max 85vw, backdrop overlay) that slides in via a `mobile-nav-open` body class; labels always shown in drawer mode.
- `shared-sidebar.js`: inject a mobile-only hamburger button + backdrop; toggle the class; close on backdrop tap, nav tap, and Escape; skip restoring the persisted expanded/collapsed state on mobile.
- `dashboard.css:351`: `280px 1fr` → `280px minmax(0, 1fr)`; raise the layout-collapsing rules from the 420px block to a new 768px block (keep 420px for font/padding fine-tuning).

**2. Login page** — copy register's fix into `login.html`: `@media (max-width: 860px)` stacking the container vertically, `width: 100%`, reduced padding/type.

**3. Landing page** — responsive navbar (smaller padding, wrapping nav links), hero padding scaled down with `h1 { font-size: clamp(32px, 9vw, 64px) }`, `.code-snippet { width: min(420px, 100%) }`, scaled section paddings; extend the 900px query and add a ~480px query (will sweep the rest of the file: features, mission, footer).

**4. Page-specific overflow fixes** — emulator modals `min(400px, calc(100vw - 32px))` and verify its 1024px block works with the new drawer; quiz grid `minmax(min(320px, 100%), 1fr)`; add 768px breakpoints to `teacherQuiz-create.html`, let its nowrap labels wrap, remove the `overflow-x: hidden !important` band-aid once the cause is fixed; `overflow-x: auto` on wide tables/pre blocks.

**5. Verify in a real mobile viewport** — serve `public/` locally and drive it with the browser at 390×844 and 768×1024 across the main flow (landing → login → register → dashboards/quiz/emulator as reachable, stubbing localStorage auth state if pages redirect). Screenshot each page and assert `document.scrollWidth <= window.innerWidth`; fix any stragglers found.

Files touched: `public/css/shared-sidebar.css`, `public/css/dashboard.css`, `public/js/shared-sidebar.js`, `public/login.html`, `public/css/landingpage.css`, `public/emulator.html`, `public/studentQuiz.html`, `public/teacherQuiz-create.html`, plus any stragglers from verification.

Note: changes go live only after you commit and redeploy to Vercel — I'll leave the commit to you unless you want me to make one.