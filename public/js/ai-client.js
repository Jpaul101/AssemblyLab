/* AssemblyLab ai-client.js — teacher AI drafting via POST /api/ai-lesson.
 * Calls the backend LLM endpoint (provider-agnostic, configured server-side).
 * Callers treat any failure (no key, offline, error) as a signal to fall back
 * to the offline generator in js/lesson-import.js / js/generator.js.
 */
(function (global) {
  'use strict';

  var API_BASE = ((global.SUPABASE_CONFIG && global.SUPABASE_CONFIG.apiBase) || '');

  async function authToken() {
    if (!global.supabase || !global.supabase.auth) return null;
    try {
      var sess = await global.supabase.auth.getSession();
      var s = sess && sess.data && sess.data.session;
      return s ? s.access_token : null;
    } catch (e) { return null; }
  }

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
      var e2 = new Error((data && data.error) || ('AI request failed (' + res.status + ')')); e2.code = 'api'; throw e2;
    }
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

  // (content, code, count) -> question slides in the teacherLesson-create
  // inline shape, so callers can push them straight into slides[].
  async function generateQuestions(content, code, count) {
    var data = await callAI({ mode: 'questions', content: String(content || ''), code: String(code || ''), count: count });
    return (data.questions || []).map(function (q) {
      if (q.type === 'code') {
        return { type: 'code', title: '', content: '', code: '', bloom: 'Remember', options: ['', '', ''], correctIndex: 0, quizQuestion: '', codeTask: q.codeTask || '', codeExpected: q.codeExpected || '' };
      }
      var options = (q.options || []).map(function (o) { return String(o || ''); }).slice(0, 3);
      while (options.length < 3) options.push('');
      return { type: 'quiz', title: '', content: '', code: '', bloom: 'Remember', options: options, correctIndex: Number(q.correctIndex || 0) || 0, quizQuestion: q.quizQuestion || '', codeTask: '', codeExpected: '' };
    });
  }

  global.AssemblyLabAI = {
    generateLesson: generateLesson,
    generateBites: generateBites,
    generateQuestions: generateQuestions
  };
})(typeof window !== 'undefined' ? window : globalThis);
