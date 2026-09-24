/* AssemblyLab ai-client.js — teacher AI drafting via POST /api/ai-lesson.
 * Calls the backend LLM endpoint (provider-agnostic, configured server-side).
 * Callers fall back to the offline generator in js/lesson-import.js /
 * js/generator.js on any failure, but MUST tell the teacher which path ran and
 * why: use describeFailure(err) for the reason and provenance() for the model
 * that answered, so an offline draft is never mistaken for AI output.
 */
(function (global) {
  'use strict';

  var API_BASE = ((global.SUPABASE_CONFIG && global.SUPABASE_CONFIG.apiBase) || '');

  // Provenance of the most recent successful call, so every caller can tell
  // the teacher whether the draft really came from the AI or from the offline
  // generator — and which model answered.
  var lastRun = null;

  async function authToken() {
    if (!global.supabase || !global.supabase.auth) return null;
    try {
      var sess = await global.supabase.auth.getSession();
      var s = sess && sess.data && sess.data.session;
      return s ? s.access_token : null;
    } catch (e) { return null; }
  }

  // Human reason a call failed. Every AI caller shows this so a fallback is
  // never silent: the teacher learns *why* the offline generator ran.
  function describeFailure(err) {
    if (!err) return 'unknown error';
    var code = String(err.code || '');
    var msg = String(err.message || '');
    if (code === 'auth') return 'you are not signed in, so the request was not sent';
    if (code === 'not_configured') return 'AI is not configured on the server (no API key)';
    if (code === 'guest_daily_quota' || /guest_daily_quota/i.test(msg)) {
      return 'you have used your daily guest AI generation — sign in with a real account to keep drafting';
    }
    var http = msg.match(/AI_HTTP_(\d{3})/);
    if (http) {
      var status = Number(http[1]);
      if (status === 401) return 'the AI endpoint rejected the sign-in token (401) — sign in again';
      if (status === 403) return 'this account is not allowed to draft with AI (403)';
      if (status === 429) return 'the AI provider is rate limiting us (429) — try again shortly';
      if (status === 500) return 'the AI request failed on the server (500)';
      if (status === 501) return 'AI is not configured on the server (501)';
      if (status === 502) return 'the AI reply could not be used (502) — try again';
      return 'the AI request failed with HTTP ' + status;
    }
    if (/failed to fetch|networkerror|load failed|fetch failed|econnrefused|network request failed/i.test(msg)) {
      return 'the AI server could not be reached — start the backend (npm run dev) and check the API base';
    }
    // The server does not know this mode: its loaded code predates the client.
    // `node backend/server.js` has no watch mode, so an edit needs a restart.
    if (/unknown mode/i.test(msg)) {
      return 'the running backend is out of date — restart it (stop the server, then npm run dev, or use npm run dev:watch)';
    }
    if (/too short|need at least/i.test(msg)) return 'the material was too short to draft from';
    if (/unusable/i.test(msg)) return 'the AI reply could not be parsed into usable items';
    return msg ? msg.slice(0, 160) : 'unknown error';
  }

  // "groq · openai/gpt-oss-120b" when known, else ''.
  function provenance() {
    if (!lastRun) return '';
    return [lastRun.provider, lastRun.model].filter(Boolean).join(' \u00b7 ');
  }

  // How many items/cases the server dropped as unverifiable in the last call.
  function lastDropped() {
    return lastRun ? (Number(lastRun.dropped) || 0) : 0;
  }

  function getLastRun() { return lastRun; }

  async function callAI(payload) {
    var token = await authToken();
    if (!token) { var e0 = new Error('Not signed in'); e0.code = 'auth'; throw e0; }
    var res = await fetch(API_BASE + '/api/ai-lesson', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      body: JSON.stringify(payload)
    });
    var data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON body */ }
    if (res.status === 501) {
      var e1 = new Error((data && data.error) || 'AI not configured'); e1.code = 'not_configured'; throw e1;
    }
    if (!res.ok || !data || !data.success) {
      var e2 = new Error((data && data.error) || ('AI request failed (' + res.status + ')'));
      // Server-provided codes (e.g. guest_daily_quota) ride along so callers
      // can branch on them; anything else stays 'api'.
      e2.code = (data && data.code) || 'api';
      e2.status = res.status;
      throw e2;
    }
    lastRun = {
      at: Date.now(),
      mode: String((payload && payload.mode) || ''),
      provider: String(data.provider || ''),
      model: String(data.model || ''),
      // Items/cases the server dropped because the reference answer did not
      // satisfy them (see api/_judge-engine.js verifyCodingItems).
      dropped: Number(data.droppedUnverified || data.droppedCases || 0) || 0
    };
    return data;
  }

  // material -> [{ title, points[], code, explain, questions[] }]
  async function generateLesson(material, opts) {
    opts = opts || {};
    var data = await callAI({
      mode: 'lesson',
      material: String(material || ''),
      topicTitle: String(opts.topicTitle || ''),
      maxBites: opts.maxBites,
      questionsPerBite: opts.questionsPerBite
    });
    return data.bites || [];
  }

  // material -> [{ title, points[], code, explain }]  (no questions)
  async function generateBites(material, opts) {
    opts = opts || {};
    var data = await callAI({
      mode: 'bites',
      material: String(material || ''),
      topicTitle: String(opts.topicTitle || ''),
      maxBites: opts.maxBites
    });
    return data.bites || [];
  }

  // A code answer must become a fill-in-the-blank, never a whole line the
  // student would retype (that leaks the answer in the code tab). The server
  // derives this too, but the client derives as well so an older deployed API
  // still yields a usable blank.
  function blankFromCodeLine(line) {
    var text = String(line == null ? '' : line).replace(/\s+/g, ' ').trim();
    var m = text.match(/^([A-Za-z][A-Za-z0-9]*\s+)([A-Za-z0-9]+)([\s\S]*)$/);
    if (!m) return null;
    return { blank: m[1] + '__' + m[3], answer: m[2] };
  }

  var MNEMONICS = ['MOV','ADD','SUB','INC','DEC','CMP','XOR','AND','OR','NOT','NEG','MUL','IMUL','DIV','IDIV','PUSH','POP','LEA','JMP','JZ','JNZ','JC','JNC','JO','JS','LOOP','INT','CALL','RET','NOP','HLT','SHL','SHR','ROL','ROR','ADC','SBB','TEST','XCHG','CBW','CWD'];

  // When the model hands back only the missing token (e.g. "AX") and no code
  // line, build the blank from an instruction it appears in inside the lesson
  // material: content mentions "ADD AX,BX ..." + answer "AX" -> "ADD __,BX".
  // Only real mnemonics count, so prose like "AX is the accumulator" is skipped.
  function blankFromContent(content, answer) {
    var token = String(answer == null ? '' : answer).trim();
    if (!token || !/^[A-Za-z0-9]+$/.test(token)) return null;
    var escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var whole = new RegExp('(^|[^A-Za-z0-9_])' + escaped + '($|[^A-Za-z0-9_])', 'i');
    var re = /\b([A-Za-z][A-Za-z0-9]{1,5})\s+([A-Za-z0-9[\]+\-*]+(?:\s*,\s*[A-Za-z0-9[\]+\-*]+)*)/g;
    var text = String(content || '');
    var best = null;
    var bestScore = -1;
    var m;
    while ((m = re.exec(text)) !== null) {
      if (MNEMONICS.indexOf(m[1].toUpperCase()) === -1) continue;
      var line = m[1] + ' ' + m[2];
      if (!whole.test(line)) continue;
      var firstOperand = String(m[2].split(',')[0] || '').trim();
      var score = (firstOperand.toUpperCase() === token.toUpperCase() ? 2 : 0) + (line.indexOf(',') !== -1 ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = line; }
    }
    if (!best) return null;
    var blanked = best.replace(new RegExp(escaped, 'i'), '__');
    return blanked.indexOf('__') !== -1 ? { blank: blanked, answer: token } : null;
  }

  // (content, code, count) -> question slides in the teacherLesson-create
  // inline shape, so callers can push them straight into slides[].
  async function generateQuestions(content, code, count) {
    var data = await callAI({ mode: 'questions', content: String(content || ''), code: String(code || ''), count: count });
    return (data.questions || []).map(function (q) {
      if (q.type === 'code') {
        var blank = String(q.codeBlank || '');
        var answer = String(q.codeExpected || '');
        if (!blank || blank.indexOf('__') === -1 || answer.split(/\s+/).length > 1) {
          var derived = answer.split(/\s+/).length > 1
            ? blankFromCodeLine(answer.indexOf('__') !== -1 ? blank : answer)
            : (blankFromContent(String(content || '') + ' ' + String(code || ''), answer) || blankFromCodeLine(answer.indexOf('__') !== -1 ? blank : answer));
          if (derived) { blank = derived.blank; answer = derived.answer; }
        }
        return { type: 'code', title: '', content: '', code: '', bloom: 'Remember', options: ['', '', ''], correctIndex: 0, quizQuestion: '', codeTask: q.codeTask || '', codeExpected: answer, codeBlank: blank };
      }
      var options = (q.options || []).map(function (o) { return String(o || ''); }).slice(0, 3);
      while (options.length < 3) options.push('');
      return { type: 'quiz', title: '', content: '', code: '', bloom: 'Remember', options: options, correctIndex: Number(q.correctIndex || 0) || 0, quizQuestion: q.quizQuestion || '', codeTask: '', codeExpected: '' };
    });
  }

  // (material, plan) -> sanitized quiz items in the builder-mappable shape
  // [{type:'mc'|'tf'|'sa'|'code'|'io', ...}]. Callers map them with
  // AssemblyLabQuizPlan.toBuilderItems and fall back to the offline generator
  // on any failure.
  async function generateQuiz(material, plan) {
    var data = await callAI({ mode: 'quiz', material: String(material || ''), plan: plan || {} });
    return data.questions || [];
  }

  // (code, context, count) -> [{ input, output, visible }] test cases for the
  // "write the whole program" grading kind. Callers MUST verify each case
  // against the reference program before saving: an AI-traced expected output
  // can be wrong, and a wrong one makes the question unpassable.
  async function generateTestCases(code, context, count) {
    var data = await callAI({
      mode: 'testcases',
      code: String(code || ''),
      context: String(context || ''),
      count: count
    });
    return data.cases || [];
  }

  global.AssemblyLabAI = {
    generateLesson: generateLesson,
    generateBites: generateBites,
    generateQuestions: generateQuestions,
    generateQuiz: generateQuiz,
    generateTestCases: generateTestCases,
    // Outcome reporting so no flow falls back silently.
    describeFailure: describeFailure,
    provenance: provenance,
    lastDropped: lastDropped,
    getLastRun: getLastRun
  };
})(typeof window !== 'undefined' ? window : globalThis);
