// api/_quiz-plan.js — pure helper module for teacher-controlled AI quiz
// generation (api/ai-lesson.js mode:"quiz") and AI test-case drafting
// (mode:"testcases").
// No express, no network: normalize the teacher's plan, build the model
// payloads, and sanitize whatever the model returns into items the quiz
// builder can actually store. Vercel convention: underscore helpers are
// never routes.

const MAX_ITEMS = 30;
const MAX_TOPICS = 8;
const MAX_CASES = 6;

// Coding items come in two gradable flavours, matching the builder's two
// code-output modes (see public/teacherQuiz-create.html + api/judge.js):
//   "completion" — fill in the "____" blanks; graded on the printed output.
//   "io"         — write the whole program; graded with input/output cases.
const CODE_MODES = ["completion", "io", "mixed"];

// ---- system prompts ----
const SYSTEM_QUIZ = [
  "You are an expert 8086 assembly teacher writing a mixed quiz from course material.",
  "Every question must be answerable from the material alone. Never invent facts, instructions, registers or flags.",
  "Return ONLY valid JSON, no markdown fences, no commentary, exactly this shape:",
  '{"questions":[{"type":"mc","prompt":"...","options":["...","...","...","..."],"correctIndex":0,"topic":"..."},{"type":"tf","prompt":"...","answer":true,"topic":"..."},{"type":"sa","prompt":"...","answer":"keyword1, keyword2","topic":"..."},{"type":"code","prompt":"...","topic":"...","starterCode":"...____...","code":"...complete program...","expectedOutput":"..."},{"type":"io","prompt":"...","topic":"...","code":"...complete program...","cases":[{"input":"","output":"...","visible":true}]}]}',
  "",
  "Rules per type:",
  '- "mc": exactly 4 options, one clearly correct, plausible but wrong distractors. "correctIndex" is the 0-based index and must vary across questions. No "all of the above".',
  '- "tf": "answer" is a JSON boolean (true or false), never a string.',
  '- "sa": a short free-text question. "answer" is 1-3 short lowercase keywords that a correct student answer must contain, separated by ", " (for example "ax, accumulator"). Never put a full sentence there.',
  '- "code" is a FILL-IN-THE-BLANK task: "starterCode" is a complete short 8086 program (max 8 lines, emu8086 syntax) with EXACTLY one blank written as four underscores "____". "code" is the same program with the blank filled in. "expectedOutput" is EXACTLY what the completed program prints, character for character.',
  '- "expectedOutput" must contain ONLY what the program prints. Never include input text in it.',
  '- If a program reads input, read one character with INT 21h AH=08h (unbuffered, NOT echoed). Never use AH=01h: it echoes the typed character into the captured output.',
  '- "io" is a WRITE-THE-WHOLE-PROGRAM task: "code" is a complete short 8086 program (max 12 lines, emu8086 syntax) that reads its input with INT 21h and prints with INT 21h (AH=02h). Give 2-4 "cases"; each case has "input" (what the program reads, one value per line, "" when it reads nothing) and "output" (EXACTLY what the program prints for that input, character for character). Set "visible": true on the first case only.',
  '- To read one character, use INT 21h with AH=08h (unbuffered, NOT echoed). Never use AH=01h: it echoes the typed character and that echo lands in the captured output, so the expected output would have to repeat the input.',
  '- "output" must contain ONLY what the program prints. Do not include the input text in it.',
  "- Trace every program by hand before writing its expected output. The expected output must be exactly right: a wrong one makes the question unpassable.",
  '- Never use "code" and "io" for the same question: "code" has a blank and "expectedOutput", "io" has no blank and a "cases" list.',
  '- For every program, end with "MOV AX, 4C00h" then "INT 21h".',
  '- Every item must copy a "topic" string exactly from the supplied TOPICS list.',
  "- Produce exactly the requested number of items per type.",
].join("\n");

// Test cases are drafted from the CORRECT program, not from prose: the model
// traces the program and reports what it prints for each input.
const SYSTEM_TESTCASES = [
  "You are an expert 8086 assembly teacher writing test cases for an auto-graded programming question.",
  "You are given the CORRECT program and the question context.",
  "Work out what the program actually does, then design input/output cases that prove a student's program is correct.",
  "Return ONLY valid JSON, no markdown fences, no commentary, exactly this shape:",
  '{"cases":[{"input":"","output":"","visible":true}]}',
  "",
  "Rules:",
  '- "input" is EXACTLY what the program reads, one value per line. Use "" when the program reads nothing.',
  '- "output" is EXACTLY what the correct program prints for that input, character for character. Trace the program; never guess.',
  '- "output" must contain ONLY what the program prints. Never include the input text in it.',
  "- Include the no-input case (input \"\") when the program reads nothing.",
  "- Prefer cases that catch common mistakes: different values, a zero, and a boundary value.",
  '- Set "visible": true on the first case only; the rest are hidden.',
  "- Never invent instructions or behaviour the program does not have.",
].join("\n");

// ---- small validators (never trust model output) ----
function asText(v, max) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
}

function asCode(v, max) {
  return String(v == null ? "" : v).replace(/\r/g, "").trim().slice(0, max);
}

function clampInt(v, min, max, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function classifyType(v) {
  const s = String(v == null ? "" : v).toLowerCase().replace(/[\s_]/g, "");
  if (s === "mc" || s === "mcq" || s === "multiple-choice" || s === "multiplechoice" || s === "multi-choice") return "mc";
  if (s === "tf" || s === "true-false" || s === "truefalse" || s === "boolean") return "tf";
  if (s === "sa" || s === "short-answer" || s === "shortanswer" || s === "short" || s === "shorttext" || s === "text") return "sa";
  if (s === "io" || s === "input-output" || s === "inputoutput" || s === "testcases" || s === "test-case" || s === "testcase" || s === "stdin" || s === "stdout") return "io";
  if (s === "code" || s === "coding" || s === "code-output" || s === "codeoutput" || s === "completion" || s === "fill-blank" || s === "fillblank") return "code";
  return "";
}

// codingMode(v) -> "completion" | "io" | "mixed" (default "completion").
function codingMode(v) {
  const s = String(v == null ? "" : v).toLowerCase().replace(/[\s_-]/g, "");
  if (s === "io" || s === "testcases" || s === "testcase" || s === "inputoutput") return "io";
  if (s === "mixed" || s === "both" || s === "any") return "mixed";
  return "completion";
}

function firstDefined(values) {
  for (let i = 0; i < values.length; i++) {
    if (values[i] !== undefined && values[i] !== null) return values[i];
  }
  return 0;
}

function asBool(v) {
  if (v === true || v === false) return v;
  const s = String(v == null ? "" : v).trim().toLowerCase();
  if (s === "true" || s === "t" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "f" || s === "0" || s === "no") return false;
  return null;
}

// normalizePlan(plan) -> { topics:[{name,count}], types:{mc,tf,sa,code}, total } | null
// Clamps every input: <=8 topics, each topic <=30, each type <=30, total <=30.
// When the type counts exceed the requested total they are trimmed (coding
// first, then short answer, then true/false, then multiple choice) so the item
// count can never blow past the token budget. Returns null when nothing is
// requested.
function normalizePlan(plan) {
  if (!plan || typeof plan !== "object") return null;
  const t = plan.types || plan.typeCounts || {};
  let mc = clampInt(firstDefined([t.mc, t.mcq, t["multiple-choice"], t.multiplechoice]), 0, MAX_ITEMS, 0);
  let tf = clampInt(firstDefined([t.tf, t["true-false"], t.truefalse, t.boolean]), 0, MAX_ITEMS, 0);
  let sa = clampInt(firstDefined([t.sa, t["short-answer"], t.shortanswer, t.shorttext, t.short, t.text]), 0, MAX_ITEMS, 0);
  let code = clampInt(firstDefined([t.code, t.coding, t["code-output"]]), 0, MAX_ITEMS, 0);
  let sum = mc + tf + sa + code;
  if (sum <= 0) return null;

  const total = Math.max(1, Math.min(MAX_ITEMS, clampInt(plan.total, 1, MAX_ITEMS, sum)));
  if (sum > total) {
    let excess = sum - total;
    const counts = { code: code, sa: sa, tf: tf, mc: mc };
    const order = ["code", "sa", "tf", "mc"];
    for (let i = 0; i < order.length && excess > 0; i++) {
      const take = Math.min(counts[order[i]], excess);
      counts[order[i]] -= take;
      excess -= take;
    }
    mc = counts.mc; tf = counts.tf; sa = counts.sa; code = counts.code;
  }
  if (mc + tf + sa + code <= 0) return null;

  const topics = [];
  const rawTopics = Array.isArray(plan.topics) ? plan.topics : [];
  for (let i = 0; i < rawTopics.length && topics.length < MAX_TOPICS; i++) {
    const rt = rawTopics[i];
    const name = asText(rt && typeof rt === "object" ? rt.name : rt, 60);
    if (!name) continue;
    const count = rt && typeof rt === "object" ? clampInt(rt.count, 0, MAX_ITEMS, 0) : 0;
    topics.push({ name: name, count: count });
  }

  return {
    topics: topics,
    types: { mc: mc, tf: tf, sa: sa, code: code },
    total: mc + tf + sa + code,
    // Which coding flavour to draft: fill-in-the-blank, write-the-whole-program
    // (test cases), or a mix of both.
    codeMode: codingMode(plan.codeMode != null ? plan.codeMode : plan.codingMode)
  };
}

// buildQuizUserPayload(material, plan) -> string
function buildQuizUserPayload(material, plan) {
  const p = plan || { topics: [], types: { mc: 0, tf: 0, sa: 0, code: 0 }, total: 0 };
  const types = p.types || { mc: 0, tf: 0, sa: 0, code: 0 };
  const mode = codingMode(p.codeMode);
  const lines = [];
  lines.push("PLAN:");
  lines.push("- Produce EXACTLY " + p.total + " items in total.");
  lines.push("- Multiple choice: " + types.mc);
  lines.push("- True/false: " + types.tf);
  lines.push("- Short answer: " + types.sa);
  lines.push("- Coding items: " + types.code);
  if (types.code > 0) {
    if (mode === "io") {
      lines.push('- CODING STYLE: every coding item must be an "io" item (students write the whole program, graded with "cases"). Do not write any "code" fill-in-the-blank items.');
    } else if (mode === "mixed") {
      lines.push('- CODING STYLE: split the coding items between "code" fill-in-the-blank items and "io" write-the-whole-program items.');
    } else {
      lines.push('- CODING STYLE: every coding item must be a "code" fill-in-the-blank item with one "____" blank and an "expectedOutput". Do not write any "io" items.');
    }
  }
  lines.push("TOPICS (use each topic string exactly as written):");
  if (Array.isArray(p.topics) && p.topics.length) {
    p.topics.forEach(function (topic) {
      lines.push("- " + topic.name + ": " + topic.count + " items");
    });
  } else {
    lines.push("- All lessons: " + p.total + " items");
  }
  lines.push("");
  lines.push("MATERIAL (may be messy — extract the teachable ideas):");
  lines.push('"""');
  lines.push(String(material == null ? "" : material));
  lines.push('"""');
  return lines.join("\n");
}

// buildTestCasesUserPayload(code, context, count) -> string
function buildTestCasesUserPayload(code, context, count) {
  const n = clampInt(count, 1, MAX_CASES, 3);
  const lines = [];
  lines.push("Write exactly " + n + " test cases for the program below.");
  const ctx = asText(context, 1200);
  if (ctx) {
    lines.push("");
    lines.push("QUESTION CONTEXT:");
    lines.push(ctx);
  }
  lines.push("");
  lines.push("CORRECT PROGRAM (this is what a student's answer must do):");
  lines.push("```");
  lines.push(asCode(code, 20000));
  lines.push("```");
  return lines.join("\n");
}

// sanitizeCases(raw, max) -> [{ input, output, visible }]
// Test cases for the io grading kind. The expected output is what decides the
// student's score, so a case without one is dropped. Only the first case is
// ever shown to students.
function sanitizeCases(raw, max) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.cases) ? raw.cases : []);
  const limit = clampInt(max, 1, MAX_CASES, 3);
  const out = [];
  for (let i = 0; i < list.length && out.length < limit; i++) {
    const c = list[i];
    if (!c || typeof c !== "object") continue;
    const output = asCode(
      c.output != null ? c.output : (c.expected != null ? c.expected : c.expectedOutput),
      400
    );
    if (!output) continue;
    out.push({
      input: asCode(c.input != null ? c.input : c.stdin, 300),
      output: output,
      // Callers may pre-verify cases and pass an explicit flag; otherwise only
      // the first case is visible.
      visible: c.visible === undefined || c.visible === null ? out.length === 0 : !!c.visible
    });
  }
  return out;
}

// sanitizeQuizItems(raw, plan) -> [{type:'mc'|'tf'|'sa'|'code'|'io', ...}]
// Validates every item, drops anything malformed, caps each type at the
// requested count and stamps `topic` (falling back to "General"). Coding items
// ("code" + "io") share the plan's single coding budget and are filtered by the
// requested codeMode. A sloppy model reply yields fewer items, never malformed
// ones.
function sanitizeQuizItems(raw, plan) {
  const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.questions) ? raw.questions : []);
  const want = (plan && plan.types) ? plan.types : { mc: MAX_ITEMS, tf: MAX_ITEMS, sa: MAX_ITEMS, code: MAX_ITEMS };
  const caps = {
    mc: clampInt(want.mc, 0, MAX_ITEMS, 0),
    tf: clampInt(want.tf, 0, MAX_ITEMS, 0),
    sa: clampInt(want.sa, 0, MAX_ITEMS, 0),
    code: clampInt(want.code, 0, MAX_ITEMS, 0)
  };
  const mode = codingMode(plan && plan.codeMode);
  const got = { mc: 0, tf: 0, sa: 0, code: 0, io: 0 };
  const out = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== "object") continue;
    const type = classifyType(item.type);
    if (!type) continue;
    // Every coding flavour draws from the same "coding items" budget.
    const isCoding = type === "code" || type === "io";
    if (!isCoding && got[type] >= caps[type]) continue;
    if (isCoding && (got.code + got.io) >= caps.code) continue;
    if (isCoding && mode === "io" && type !== "io") continue;
    if (isCoding && mode === "completion" && type !== "code") continue;
    const topic = asText(item.topic || item.section || item.lesson, 60) || "General";

    if (type === "mc") {
      const prompt = asText(item.prompt || item.question || item.quizQuestion, 240);
      const rawOptions = (Array.isArray(item.options) ? item.options : []).map(function (o) { return asText(o, 120); });
      const options = rawOptions.filter(Boolean).slice(0, 4);
      if (!prompt || options.length < 2) continue;
      const answerText = asText(item.correctAnswer != null ? item.correctAnswer : item.answer, 120);
      let ci = answerText
        ? options.findIndex(function (o) { return o.toLowerCase() === answerText.toLowerCase(); })
        : -1;
      if (ci < 0) {
        const rawIdx = Number(item.correctIndex);
        if (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < rawOptions.length && rawOptions[rawIdx]) {
          ci = options.indexOf(rawOptions[rawIdx]);
        }
      }
      if (ci < 0) ci = 0;
      out.push({ type: "mc", prompt: prompt, options: options, correctIndex: ci, topic: topic });
      got.mc++;
      continue;
    }

    if (type === "tf") {
      const prompt = asText(item.prompt || item.question, 240);
      const answer = asBool(item.answer != null ? item.answer : item.correctAnswer);
      if (!prompt || answer === null) continue;
      out.push({ type: "tf", prompt: prompt, answer: answer, topic: topic });
      got.tf++;
      continue;
    }

    if (type === "sa") {
      const prompt = asText(item.prompt || item.question, 240);
      // Short answers are graded by keyword coverage, so the reference answer
      // must be keywords the student's text has to contain.
      const answer = asText(
        item.answer != null ? item.answer : (item.correctAnswer != null ? item.correctAnswer : item.keywords),
        200
      );
      if (!prompt || !answer) continue;
      out.push({ type: "sa", prompt: prompt, answer: answer, topic: topic });
      got.sa++;
      continue;
    }

    if (type === "io") {
      const prompt = asText(item.prompt || item.question || item.codeTask, 240);
      const program = asCode(item.code != null ? item.code : (item.solution != null ? item.solution : item.expectedCode), 4000);
      const cases = sanitizeCases(item.cases, MAX_CASES);
      // Write-the-whole-program items are graded case by case: without a
      // program to compare against and at least one case with an expected
      // output there is nothing to score.
      if (!prompt || !program || !cases.length) continue;
      out.push({ type: "io", prompt: prompt, code: program, cases: cases, topic: topic });
      got.io++;
      continue;
    }

    // type === "code"
    const prompt = asText(item.prompt || item.question || item.codeTask, 240);
    const starter = asCode(item.starterCode != null ? item.starterCode : (item.codeTemplate != null ? item.codeTemplate : item.starter), 600);
    const code = asCode(item.code != null ? item.code : (item.solution != null ? item.solution : item.expectedCode), 600);
    const expected = asCode(item.expectedOutput != null ? item.expectedOutput : (item.output != null ? item.output : item.expected), 400);
    // Coding items are fill-in-the-blank drafts: without a blank, a completed
    // program and its exact output there is nothing for the browser judge to
    // grade, so drop the item instead of storing a broken one.
    if (!prompt || !starter || !code || !expected || starter.indexOf("____") === -1) continue;
    out.push({
      type: "code",
      prompt: prompt,
      starterCode: starter,
      code: code,
      expectedOutput: expected,
      sampleInput: asCode(item.sampleInput, 200),
      topic: topic
    });
    got.code++;
  }

  return out;
}

module.exports = {
  SYSTEM_QUIZ,
  SYSTEM_TESTCASES,
  normalizePlan,
  buildQuizUserPayload,
  buildTestCasesUserPayload,
  sanitizeQuizItems,
  sanitizeCases,
  codingMode,
  MAX_CASES,
  CODE_MODES
};
