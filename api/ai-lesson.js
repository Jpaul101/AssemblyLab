// Serverless function: POST /api/ai-lesson
// Teacher-only AI drafting: simplifies raw course material into short "bite"
// lessons and writes clean quiz/code questions. Provider-agnostic via _ai.js.
// Guest accounts (role='guest', migration 028) are admitted with a DB-backed
// daily quota charged per provider call (mode 'quiz' vs everything else).
// Modes (JSON body):
//   { mode: "lesson",    material, topicTitle?, maxBites?, questionsPerBite? }
//       -> { bites: [{ title, points[], code, explain, questions[] }] }
//   { mode: "bites",     material, topicTitle?, maxBites? }
//       -> { bites: [{ title, points[], code, explain }] }
//   { mode: "questions", content, code?, count? }
//       -> { questions: [{ type:"quiz", quizQuestion, options[3], correctIndex }
//                        | { type:"code", codeTask, codeBlank, codeExpected }] }
//   { mode: "quiz",      material, plan:{ total, types:{mc,tf,sa,code}, codeMode, topics:[{name,count}] } }
//       -> { questions: [{ type:"mc", prompt, options[4], correctIndex, topic }
//                        | { type:"tf", prompt, answer:boolean, topic }
//                        | { type:"sa", prompt, answer, topic }
//                        | { type:"code", prompt, starterCode, code, expectedOutput, sampleInput, topic }
//                        | { type:"io", prompt, code, cases:[{input,output,visible}], topic }] }
//   { mode: "testcases", code, context?, count? }
//       -> { cases: [{ input, output, visible }] }
// Ported to backend/server.js as POST /api/ai-lesson.

const { handleOptions, sendJson, supabase } = require("./_supabase");
const { askAI, aiConfigured, extractJson, resolveProvider, resolveModel } = require("./_ai");
const {
  SYSTEM_QUIZ,
  SYSTEM_TESTCASES,
  normalizePlan,
  buildQuizUserPayload,
  buildTestCasesUserPayload,
  sanitizeQuizItems,
  sanitizeCases,
} = require("./_quiz-plan");
const { verifyCodingItems, gradeIO, DEFAULT_MAX_STEPS } = require("./_judge-engine");

const MAX_MATERIAL_CHARS = 12000;
const TIMEOUT_MS = 55000;

const SHARED_RULES = [
  "You are an expert computer-architecture teacher preparing micro-lessons for undergraduate students learning 8086 assembly (emu8086 syntax).",
  "Goal: make the material SHORT, SIMPLE and TEACHABLE. Rewrite everything in plain English a beginner understands. Never copy raw source text.",
  "One idea per bite. title: max 8 words, plain language, no 'Part 1/2' numbering.",
  "points: 2 to 4 bullets. Each is ONE complete sentence of max 140 characters. No bullet markers inside the text.",
  "Define a technical term inside the same sentence where it is first used.",
  "If the material contains assembly code, pick ONE short example (max 4 lines) as 'code' and write a one-sentence 'explain' of what it does. Otherwise use empty strings.",
  "Keep every 8086 fact accurate. Never invent instructions, registers or flags.",
  "Cover the material in order across bites; prefer splitting into more bites over truncating ideas.",
].join("\n");

const QUESTION_RULES = [
  "Question rules (applied to every bite):",
  "- Every question must be answerable from that bite's points and code alone.",
  '- Type "quiz": a direct question (e.g. "What does MOV AX, 5 do?"), EXACTLY 3 options, one clearly correct, plausible but wrong distractors. No "all of the above".',
  "- correctIndex: 0-based index of the correct option. Vary it across questions.",
  '- At most one type "code" question per bite, written as a fill-in-the-blank: "codeTask" says what the student should do; "codeBlank" is ONE 8086 instruction line with the missing part replaced by "__" (e.g. "MOV __, 5"); "codeExpected" is ONLY the missing token, never the whole line (e.g. "AX").',
].join("\n");

const SYSTEM_BITES = SHARED_RULES +
  "\n\nReturn ONLY valid JSON, no markdown fences, no commentary, exactly this shape:\n" +
  '[{"title":"...","points":["..."],"code":"","explain":""}]';

function systemLesson(questionsPerBite) {
  return SHARED_RULES + "\n\n" + QUESTION_RULES +
    "\nWrite exactly " + questionsPerBite + " questions per bite.\n" +
    "Return ONLY valid JSON, no markdown fences, no commentary, exactly this shape:\n" +
    '[{"title":"...","points":["..."],"code":"","explain":"","questions":[{"type":"quiz","quizQuestion":"...","options":["...","...","..."],"correctIndex":0},{"type":"code","codeTask":"...","codeBlank":"MOV __, 5","codeExpected":"AX"}]}]';
}

const SYSTEM_QUESTIONS = [
  "You are an expert 8086 assembly teacher writing quick-check questions for a micro-lesson the student just read.",
  "Every question must be answerable from the material alone.",
  '- Type "quiz": a direct question (e.g. "What does MOV AX, 5 do?"), EXACTLY 3 options, one clearly correct, plausible but wrong distractors. No "all of the above".',
  "- correctIndex: 0-based index of the correct option. Vary it across questions.",
  '- Type "code": ONE instruction line with the missing part replaced by "__", plus "codeExpected" holding ONLY the missing token. No whole-line answers.',
  "Return ONLY valid JSON, no markdown fences, no commentary, exactly this shape:",
  '[{"type":"quiz","quizQuestion":"...","options":["...","...","..."],"correctIndex":0},{"type":"code","codeTask":"...","codeBlank":"MOV __, 5","codeExpected":"AX"}]',
].join("\n");

// ---- sanitizers (never trust model output) ----
function asText(v, max) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
}

function asCode(v, max) {
  return String(v == null ? "" : v).replace(/\r/g, "").trim().slice(0, max);
}

// Turn a full instruction line into a fill-in-the-blank: blank the first operand
// after the mnemonic so the answer is the token the student must supply.
// "MOV AX, 5" -> { codeBlank: "MOV __, 5", codeExpected: "AX" }. Returns null
// when there is no operand to blank.
function deriveBlank(line) {
  const text = String(line == null ? "" : line).replace(/\s+/g, " ").trim();
  const parts = text.match(/^([A-Za-z][A-Za-z0-9]*\s+)([A-Za-z0-9]+)([\s\S]*)$/);
  if (!parts) return null;
  return { codeBlank: parts[1] + "__" + parts[3], codeExpected: parts[2] };
}

const MNEMONICS = new Set(["MOV", "ADD", "SUB", "INC", "DEC", "CMP", "XOR", "AND", "OR", "NOT", "NEG", "MUL", "IMUL", "DIV", "IDIV", "PUSH", "POP", "LEA", "JMP", "JZ", "JNZ", "JC", "JNC", "JO", "JS", "LOOP", "INT", "CALL", "RET", "NOP", "HLT", "SHL", "SHR", "ROL", "ROR", "ADC", "SBB", "TEST", "XCHG", "CBW", "CWD"]);

// What the prompt says the student is doing, so we blank the instruction it
// means when the material holds several ("the addition ..." -> ADD).
const MNEMONIC_HINTS = [
  [/\b(add|addition|adds|sum)\b/i, "ADD"],
  [/\b(sub|subtract|subtracts|difference)\b/i, "SUB"],
  [/\b(mov|move|moves|copy|copies|load|loads|store|stores)\b/i, "MOV"],
  [/\b(inc|increment|increments)\b/i, "INC"],
  [/\b(dec|decrement|decrements)\b/i, "DEC"],
  [/\b(cmp|compare|compares)\b/i, "CMP"],
  [/\bxor\b/i, "XOR"],
];

function startsWithMnemonic(line) {
  const m = String(line == null ? "" : line).trim().match(/^([A-Za-z][A-Za-z0-9]*)/);
  return !!m && MNEMONICS.has(m[1].toUpperCase());
}

function hasWholeToken(text, token) {
  const escaped = String(token).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(^|[^A-Za-z0-9_])" + escaped + "($|[^A-Za-z0-9_])", "i").test(String(text || ""));
}

// The model sometimes returns only the missing token ("AX") with no code line.
// Rebuild the instruction from the lesson material itself: "MOV AX,5 ...
// ADD AX,BX ..." + answer "AX" + prompt about "addition" -> "ADD __,BX".
function deriveBlankFromMaterial(material, prompt, answer) {
  const token = String(answer || "").trim();
  if (!token || !/^[A-Za-z0-9]+$/.test(token)) return null;
  const text = String(material || "");
  const re = /\b([A-Za-z][A-Za-z0-9]{1,5})\s+([A-Za-z0-9[\]+\-*]+(?:\s*,\s*[A-Za-z0-9[\]+\-*]+)*)/g;
  const candidates = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const mnem = m[1].toUpperCase();
    if (!MNEMONICS.has(mnem)) continue;
    const line = m[1] + " " + m[2];
    if (hasWholeToken(line, token)) candidates.push({ mnem: mnem, line: line });
  }
  if (!candidates.length) return null;
  const wanted = (function () {
    for (const [pattern, mnem] of MNEMONIC_HINTS) if (pattern.test(String(prompt || ""))) return mnem;
    return "";
  })();
  function score(c) {
    let s = 0;
    if (wanted && c.mnem === wanted) s += 5;
    const firstOperand = String(c.line.split(/\s+/)[1] || "").split(",")[0].trim();
    if (firstOperand.toUpperCase() === token.toUpperCase()) s += 3;
    if (c.line.indexOf(",") !== -1) s += 1;
    return s;
  }
  candidates.sort((a, b) => score(b) - score(a));
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const blanked = candidates[0].line.replace(new RegExp(escaped, "i"), "__");
  if (blanked.indexOf("__") === -1) return null;
  return { codeBlank: blanked, codeExpected: token };
}

function sanitizeQuestions(arr, maxCount, material) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  for (const q of arr) {
    if (out.length >= maxCount) break;
    const type = String((q && q.type) || "quiz").toLowerCase() === "code" ? "code" : "quiz";
    if (type === "code") {
      const codeTask = asText(q.codeTask || q.prompt, 200);
      let codeBlank = asCode(q.codeBlank || q.codeTemplate, 200);
      let codeExpected = asCode(q.codeExpected || q.answer, 200);
      // Students must fill a gap, never retype a whole line. Reject a blank that
      // is not a real instruction (e.g. prose "__ is"), and derive a consistent
      // "instruction with __ / missing token" pair from the line — or, when the
      // model only sent the token, from the material the question came from.
      const tokenOnly = !!codeExpected && codeExpected.split(/\s+/).length === 1;
      const blankOk = codeBlank.indexOf("__") !== -1 && startsWithMnemonic(codeBlank);
      if (!blankOk || !tokenOnly) {
        const line = codeExpected.indexOf("__") !== -1 ? codeBlank : codeExpected;
        let derived = codeExpected.split(/\s+/).length > 1 ? deriveBlank(line) : null;
        if (!derived) derived = deriveBlankFromMaterial(material, codeTask, codeExpected);
        if (!derived) derived = deriveBlank(line);
        if (!derived) continue;
        codeBlank = derived.codeBlank;
        codeExpected = derived.codeExpected;
      }
      if (!codeTask || !codeBlank || codeBlank.indexOf("__") === -1) continue;
      if (!codeExpected || codeExpected.indexOf("__") !== -1) continue;
      out.push({ type: "code", quizQuestion: "", options: [], correctIndex: 0, codeTask: codeTask, codeBlank: codeBlank, codeExpected: codeExpected });
      continue;
    }
    const prompt = asText(q.quizQuestion || q.prompt || q.question, 240);
    let options = (Array.isArray(q.options) ? q.options : []).map((o) => asText(o, 120)).filter(Boolean);
    if (!prompt || options.length < 2) continue;
    if (options.length > 3) options = options.slice(0, 3);
    while (options.length < 3) options.push("");
    let ci = Number(q.correctIndex);
    if (!Number.isInteger(ci) || ci < 0 || ci >= options.length) ci = 0;
    out.push({ type: "quiz", quizQuestion: prompt, options: options, correctIndex: ci, codeTask: "", codeBlank: "", codeExpected: "" });
  }
  return out;
}

function sanitizeBites(arr, opts) {
  const o = opts || {};
  let list = Array.isArray(arr) ? arr : (arr && Array.isArray(arr.bites) ? arr.bites : []);
  const out = [];
  for (const item of list) {
    if (out.length >= (o.maxBites || 8)) break;
    const title = asText(item && item.title, 80) || "Bite " + (out.length + 1);
    const points = (Array.isArray(item && item.points) ? item.points : [])
      .map((p) => asText(p, 220)).filter(Boolean).slice(0, 6);
    if (!points.length) continue;
    const code = asCode(item && item.code, 300);
    const explain = asText(item && item.explain, 240);
    const bite = { title: title, points: points, code: code, explain: explain };
    if (o.withQuestions) bite.questions = sanitizeQuestions(item && item.questions, o.questionsPerBite || 5, points.join(" ") + " " + code);
    out.push(bite);
  }
  return out;
}

function clampInt(v, min, max, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.round(n)));
}

// Guest daily quota (migration 028). Returns null when the call may proceed,
// or a { status, body } to send. Called after each mode's input validation so
// a rejected request never burns a guest's daily generation.
async function chargeGuestQuota(uid, kind) {
  const { error } = await supabase.rpc("consume_guest_ai_quota", { p_uid: uid, p_kind: kind });
  if (!error) return null;
  const msg = String(error.message || "");
  if (msg.indexOf("GUEST_QUOTA_EXCEEDED") !== -1) {
    return {
      status: 429,
      body: {
        error: "You've used your daily guest AI generation. Sign in with a real account to keep drafting.",
        code: "guest_daily_quota",
      },
    };
  }
  return { status: 500, body: { error: "Guest quota check failed: " + msg } };
}

module.exports = async (req, res) => {
  if (handleOptions(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed" });

  if (!aiConfigured("lesson")) {
    return sendJson(res, 501, {
      error: "AI lesson generation not configured. Set AI_API_KEY (or LESSON_API_KEY) in .env (see .env.example).",
      code: "not_configured",
    });
  }
  if (!supabase) return sendJson(res, 500, { error: "Supabase service not configured." });

  // Teacher-only access (same model as the other /api endpoints)
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return sendJson(res, 401, { error: "Missing or invalid authorization header" });
  }
  const token = authHeader.split(" ")[1];

  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return sendJson(res, 401, { error: "Invalid or expired token" });

    const { data: profile, error: profileError } = await supabase
      .from("user_profiles")
      .select("*")
      .eq("id", user.id)
      .single();
    if (profileError || !profile) return sendJson(res, 403, { error: "No profile found for this account" });
    if (String(profile.account_status || "") === "suspended") return sendJson(res, 403, { error: "This account is suspended" });
    const role = String(profile.role || "");
    const isGuest = role === "guest";
    if (role !== "teacher" && role !== "professor" && role !== "admin" && !isGuest) {
      return sendJson(res, 403, { error: "Teacher access required" });
    }

    const body = req.body || {};
    const mode = String(body.mode || "lesson");

    if (mode === "lesson" || mode === "bites") {
      const material = String(body.material || "").trim().slice(0, MAX_MATERIAL_CHARS);
      if (material.length < 200) return sendJson(res, 400, { error: "Material too short — need at least a few paragraphs." });
      const topicTitle = asText(body.topicTitle, 80);
      const maxBites = clampInt(body.maxBites, 1, 8, 5);
      const withQuestions = mode === "lesson";
      const questionsPerBite = withQuestions ? clampInt(body.questionsPerBite, 3, 8, 5) : 0;

      const system = withQuestions ? systemLesson(questionsPerBite) : SYSTEM_BITES;
      const userPayload =
        (topicTitle ? "TOPIC: " + topicTitle + "\n" : "") +
        "Create up to " + maxBites + " bites" + (withQuestions ? " with " + questionsPerBite + " questions each." : ".") +
        "\n\nMATERIAL (may be messy — extract the teachable ideas):\n\"\"\"\n" + material + "\n\"\"\"";

      if (isGuest) {
        const quota = await chargeGuestQuota(user.id, "lesson");
        if (quota) return sendJson(res, quota.status, quota.body);
      }

      const raw = await askAI({ ns: "lesson", system: system, user: userPayload, temperature: 0.4, maxOutputTokens: 8192, timeoutMs: TIMEOUT_MS });
      const parsed = extractJson(raw);
      const bites = sanitizeBites(parsed, { maxBites: maxBites, withQuestions: withQuestions, questionsPerBite: questionsPerBite });
      if (!bites.length) return sendJson(res, 502, { error: "AI returned an unusable response — try again." });
      return sendJson(res, 200, { success: true, mode: mode, provider: resolveProvider("lesson"), model: resolveModel("lesson"), bites: bites });
    }

    if (mode === "questions") {
      const content = String(body.content || "").trim().slice(0, MAX_MATERIAL_CHARS);
      const code = String(body.code || "").trim().slice(0, 2000);
      if (content.length < 30 && !code) return sendJson(res, 400, { error: "Write the lesson content first, then auto-generate." });
      const count = clampInt(body.count, 3, 10, 5);

      const userPayload =
        "Write exactly " + count + " question items.\n\nMATERIAL:\n\"\"\"\n" + content +
        (code ? "\n\nCODE EXAMPLE:\n" + code : "") + "\n\"\"\"";

      if (isGuest) {
        const quota = await chargeGuestQuota(user.id, "lesson");
        if (quota) return sendJson(res, quota.status, quota.body);
      }

      const raw = await askAI({ ns: "lesson", system: SYSTEM_QUESTIONS, user: userPayload, temperature: 0.4, maxOutputTokens: 4096, timeoutMs: TIMEOUT_MS });
      const parsed = extractJson(raw);
      const questions = sanitizeQuestions(Array.isArray(parsed) ? parsed : (parsed && parsed.questions), count, content + "\n" + code);
      if (!questions.length) return sendJson(res, 502, { error: "AI returned an unusable response — try again." });
      return sendJson(res, 200, { success: true, mode: mode, provider: resolveProvider("lesson"), model: resolveModel("lesson"), questions: questions });
    }

    if (mode === "quiz") {
      const plan = normalizePlan(body.plan);
      if (!plan) return sendJson(res, 400, { error: "Set at least one question type before generating." });
      const material = String(body.material || "").trim().slice(0, MAX_MATERIAL_CHARS);
      if (material.length < 200) return sendJson(res, 400, { error: "Material too short — need at least a few paragraphs." });

      if (isGuest) {
        const quota = await chargeGuestQuota(user.id, "quiz");
        if (quota) return sendJson(res, quota.status, quota.body);
      }

      const raw = await askAI({ ns: "lesson", system: SYSTEM_QUIZ, user: buildQuizUserPayload(material, plan), temperature: 0.4, maxOutputTokens: 8192, timeoutMs: TIMEOUT_MS });
      const parsed = extractJson(raw);
      const questions = sanitizeQuizItems(parsed && Array.isArray(parsed) ? parsed : (parsed && parsed.questions), plan);
      if (!questions.length) return sendJson(res, 502, { error: "AI returned an unusable response — try again." });

      // Run every coding item's reference answer through the real 8086 engine
      // and drop the ones it does not satisfy. A generated question whose own
      // correct answer fails is unpassable, so it must never reach the builder.
      let verified = questions;
      let droppedUnverified = 0;
      try {
        const check = await verifyCodingItems(questions, DEFAULT_MAX_STEPS);
        verified = check.items;
        droppedUnverified = check.dropped.length;
        if (droppedUnverified) {
          console.warn("ai-lesson quiz: dropped " + droppedUnverified + " coding item(s):",
            check.dropped.map((d) => d.reason));
        }
      } catch (e) {
        console.warn("ai-lesson quiz: coding verification skipped:", (e && e.message) || e);
      }
      if (!verified.length) {
        return sendJson(res, 502, { error: "AI returned coding questions whose reference answers did not work — try again." });
      }
      return sendJson(res, 200, {
        success: true, mode: mode,
        provider: resolveProvider("lesson"), model: resolveModel("lesson"),
        questions: verified, droppedUnverified: droppedUnverified
      });
    }

    if (mode === "testcases") {
      const code = String(body.code || "").replace(/\r/g, "").trim().slice(0, 20000);
      if (!code) return sendJson(res, 400, { error: "Write the correct program first, then generate test cases." });
      const context = asText(body.context, 1200);
      const count = clampInt(body.count, 1, 6, 3);

      if (isGuest) {
        const quota = await chargeGuestQuota(user.id, "lesson");
        if (quota) return sendJson(res, quota.status, quota.body);
      }

      const raw = await askAI({ ns: "lesson", system: SYSTEM_TESTCASES, user: buildTestCasesUserPayload(code, context, count), temperature: 0.3, maxOutputTokens: 2048, timeoutMs: TIMEOUT_MS });
      const parsed = extractJson(raw);
      const cases = sanitizeCases(parsed && parsed.cases, count);
      if (!cases.length) return sendJson(res, 502, { error: "AI returned no usable test cases — try again." });

      // The model predicts the output by tracing the program, which is not
      // always right. Run every case against the reference program here and
      // keep only the ones it actually passes: a wrong expected output makes
      // the question unpassable for students.
      let verifiedCases = cases;
      let droppedCases = 0;
      try {
        const run = await gradeIO({ source: code, cases: cases, maxSteps: DEFAULT_MAX_STEPS });
        verifiedCases = cases.filter(function (c, i) {
          return !!(run.perCase[i] && run.perCase[i].pass);
        });
        droppedCases = cases.length - verifiedCases.length;
      } catch (e) {
        console.warn("ai-lesson testcases: verification skipped:", (e && e.message) || e);
      }
      if (!verifiedCases.length) {
        return sendJson(res, 502, { error: "The AI's test cases did not match what your program actually prints — try again or add them by hand." });
      }
      // Exactly one example is shown to students.
      verifiedCases = verifiedCases.map(function (c, i) {
        return { input: c.input, output: c.output, visible: i === 0 };
      });
      return sendJson(res, 200, {
        success: true, mode: mode,
        provider: resolveProvider("lesson"), model: resolveModel("lesson"),
        cases: verifiedCases, droppedCases: droppedCases
      });
    }

    return sendJson(res, 400, { error: "Unknown mode. Use 'lesson', 'bites', 'questions', 'quiz' or 'testcases'." });
  } catch (err) {
    console.error("ai-lesson error:", err);
    const msg = err && err.code === "not_configured" ? "AI not configured." : (err && err.message) || "AI request failed";
    return sendJson(res, err && err.status ? err.status : 500, { error: msg });
  }
};


