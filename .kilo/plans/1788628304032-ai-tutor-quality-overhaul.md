# AI Tutor Response Quality Overhaul

## Problem (from user's session transcript)

All three bad responses trace to confirmed root causes in `public/js/8086-emulator.js`:

| Symptom | Root cause | Code location |
|---|---|---|
| "AI reply was malformed — showing built-in analysis" (whole program) | `max_tokens: 400` truncates the program-explain JSON mid-string; malformed reply then cached 24h | `_buildRequest` line ~2559-2573; cache set at ~3734 |
| Hallucinated "AX changed 0000h → 0008h" (should be 0005h) | Per-step prompt sends instruction text + "changed: AX, IP" but NOT the recorded before→after values; attached "machine context" is the *final* run state, not the state at that step; 8b model guesses | `explainStepRecord` line ~3806-3821; `buildTutorContext` ~3594 |
| Verbose circular HLT answer (enumerates every unchanged register) | Quick-action prompt literally asks "why the registers changed the way they did"; no brevity rule in TUTOR_SYS | `tutorQuick` line ~3798-3800; `TUTOR_SYS` ~3529 |
| Robotic fallback ("This program contains 4 executable instructions, 3 directives...") | `localProgramExplain` is static keyword inventory; ignores actual run trace in `stepRecords` | `localProgramExplain` ~2873-3044 |

## Decisions (confirmed with user)

- **Model**: switch Groq model to `llama-3.3-70b-versatile` for ALL tutor requests. Quota risk mitigated by existing key rotation + reply cache; 429 path already shows "resting until midnight" message.
- **Scope**: full overhaul — core fixes + run-data-driven fallback + dead-code cleanup + stale copy.

## Changes (all in `public/js/8086-emulator.js` unless noted)

### 1. Request config — model, max_tokens, JSON mode
`_buildRequest(provider, sys, userMsg)` (line ~2559):
- Groq: `model: 'llama-3.3-70b-versatile'`.
- Add optional 4th param `opts = {maxTokens, jsonMode}`:
  - Groq: `max_tokens: opts.maxTokens || 800`; when `jsonMode`, add `response_format: {type: 'json_object'}` (prompts must keep the word "JSON" — they already do).
  - Cloudflare: `maxTokens: opts.maxTokens || 800` (no response_format — external worker contract stays as-is).
- `tutorRequest(sys, userMsg, renderFn, opts)` (line ~3695): accept and forward `opts` to both `_buildRequest` call sites (~3713, ~3724). Defaults keep plain chat unchanged (800 tokens, no JSON mode).

### 2. Whole-program explain — stop truncation, ground in run results
`tutorProgramExplain` (line ~3823):
- Call with `{maxTokens: 1024, jsonMode: true}`.
- When `stepRecords.length > 0`, append an "Execution results" block to `userMsg`: steps executed, final registers (reuse `toH4` formatting like `buildTutorContext`), final flags, halted state, and joined program output (cap output at ~400 chars).
- Rewrite system prompt (line ~3834): keep RAW JSON contract; ask for title ≤ 6 words, 2-sentence summary, exactly 3-5 steps of ≤ ~15 words each, 2-4 concepts; instruct: "When Execution results are provided, use those actual values (e.g. final register contents) in the summary."
- Truncation guard: after `readAiEnvelope`, if Groq `choices[0].finish_reason === 'length'`, treat as parse failure (go to fallback, do not cache).

### 3. Per-step explain — pass real before→after values
`explainStepRecord` (line ~3806):
- Build the value trace from the record itself using existing `formatRegisterTrace(rec.changedRegs, rec.beforeRegs, rec.afterRegs)` and `formatFlagTrace(...)` (~2342-2352): e.g. `AX: 0000h -> 0005h, IP: 0000h -> 0001h`, or `no register or flag changes`.
- Extend `sendTutorMessage(presetText, opts)` with optional `{promptText, contextOverride}`:
  - `promptText` — full text sent to the model (instruction + step index + value trace + "Use ONLY these recorded values; never guess values."); `presetText` stays the short version shown in the user bubble.
  - `contextOverride` — when provided, replaces `'Machine context:\n' + buildTutorContext()` (the current/final state is misleading for historical steps; label the block "Recorded step data" and skip the live snapshot).
- Fallbacks when record values are missing (e.g. after page reload): keep current behavior.

### 4. Quick-action prompt — state-aware brevity
`tutorQuick('step')` (line ~3798):
- Inspect the last `stepRecords` entry. If `changedRegs` and `changedFlags` are both empty, send: "Explain the current step (the last instruction I executed) and what it did. If nothing changed, say so in one short sentence — do not list unchanged registers."
- Otherwise keep the existing wording.

### 5. TUTOR_SYS improvements (line ~3529)
Add two rules to the existing prompt (keep everything else, single string constant):
- Value grounding: "When explaining a step or the current run, only state register/flag values that appear in the provided data. Never invent values."
- No-change brevity: "If an instruction changed nothing (e.g. HLT, NOP), say so in one sentence; never enumerate unchanged registers one by one."

### 6. Upgraded built-in fallback — use actual run data
`localProgramExplain(code)` (line ~2873) → `localProgramExplain(code, runData)`:
- Build `runData` from `stepRecords` when available (new helper): total steps; collapsed instruction trace (if an instruction repeats ≥ 3 consecutive/periodic times, emit one entry like "ADD AX,CX — repeated 5 times (loop)"; cap at ~10 entries); final registers; final flags; output text.
- Natural-language rewrite: lead with what the program *does*, not inventory counts. Example: title "Add two numbers and halt"; summary "Loads 5 into AX and 3 into BX, adds them so AX ends at 0008h, then halts after 4 steps." Steps use real values where known (MOV AX,5 → "Load AX with 5 (AX = 0005h)"), loops collapsed.
- Keep static analysis as the no-run path, but reword: drop the "contains X executable instructions, Y directives" lead sentence; keep counts at most as a trailing detail.
- Update call site (~3839) and keep `sanitizeProgramExplain` applied.

### 7. Cache hygiene
`tutorRequest` (line ~3695):
- Add optional `validate(raw)` callback in `opts`; only call `tutorCacheSet` when validation passes (or when no validator — plain chat replies cache as today).
- Program explain passes a validator that requires `parseAiPayload` + title/summary/steps sanity; chat passes none.
- This prevents a truncated/garbage reply from being replayed for 24h.

### 8. Cleanup
- Delete dead `EXPLAIN_SYS` (line ~2545) — verify zero references first (grep confirms only the definition exists today).
- Delete the duplicated key-rotation block (lines ~2640-2675: second copies of `getCurrentKey`, `rotateKey`, `allKeysExhausted`, `maybeUnexhaustKeys`, `setApiKey`); keep the first set (~2589-2638).
- Fix stale welcome copy (line ~3577): "Step notes appear here automatically" → reflect reality: explanations live on the ?-buttons in the Steps panel and in this chat.
- Line ~2533 "Time travel cleared stale step notes" → "cleared step explanations".

## Out of scope
- Cloudflare Worker internals (external code, not in repo) — only the `maxTokens` we send changes.
- Emulator core, run/step logic, backend/api routes, UI styling beyond the copy fixes.

## Verification
1. `node --check public/js/8086-emulator.js` (syntax).
2. Grep to confirm: no remaining `EXPLAIN_SYS` references; no duplicate `function setApiKey`/`getCurrentKey` definitions.
3. Manual test with a Groq key in localStorage (`8086_wkey`), program `MOV AX, 5` / `MOV BX, 3` / `ADD AX, BX` / `HLT`:
   - Run, then "Explain my whole program" → valid JSON card, no "malformed" hint, summary mentions the real result (AX = 0008h); network tab shows `llama-3.3-70b-versatile` + `response_format` for this request.
   - "?" on step 0 → answer states AX: 0000h → 0005h exactly; no invented values.
   - "Explain current step" after HLT → short, no per-register enumeration.
   - With key removed (or forced parse failure) → fallback card reads naturally and includes final register values from the run.
   - Repeat a cached identical question → served from cache, no network call (and malformed replies are never cached: force a bad reply once, retry, observe a fresh request).
