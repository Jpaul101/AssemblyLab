/* AssemblyLab quiz-plan.js — shared generation-plan form + builder mapping.
 * Used by the quiz builder's "Generate from file" dialog and the Lesson
 * Library "Generate quiz" modal so both flows ask the teacher for the same
 * total / per-type plan. A plan always draws on all of the source material
 * (there is no per-topic breakdown). Exposes:
 *   render(container, opts)   -> draw the form
 *   read(container)           -> the plan object for the API
 *   toBuilderItems(questions) -> { items, counts, skipped }
 *   generateQuizItems(opts)   -> AI first, caller's offline mapper second
 *   openModal(settings) / closeModal()
 * The server (api/_quiz-plan.js) re-validates everything; this module never
 * trusts its own inputs either.
 */
(function (global) {
  'use strict';

  var MAX_ITEMS = 30;
  var STYLE_ID = 'alQuizPlanStyles';

  var TYPE_LABELS = [
    ['mc', 'Multiple choice'],
    ['tf', 'True / false'],
    ['sa', 'Short answer'],
    ['code', 'Coding']
  ];

  // How coding items are graded — mirrors the builder's two code-output modes.
  var CODE_MODE_LABELS = [
    ['completion', 'Fill in the blanks'],
    ['io', 'Test cases (write the whole program)'],
    ['mixed', 'Mix of both']
  ];

  function clampInt(value, min, max, dflt) {
    var n = Number(value);
    if (!Number.isFinite(n)) return dflt;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function injectStyles() {
    if (!global.document || document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.al-quiz-plan { display: grid; gap: 10px; }',
      '.al-quiz-plan .al-qp-row { display: grid; gap: 10px; }',
      '.al-quiz-plan .al-qp-field { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #64748b; }',
      '.al-quiz-plan .al-qp-field input { width: 84px; }',
      '.al-quiz-plan .al-qp-types { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }',
      '.al-quiz-plan .al-qp-types .al-qp-field { flex-direction: column; align-items: flex-start; gap: 4px; }',
      '.al-quiz-plan .al-qp-types .al-qp-field input { width: 100%; }',
      '.al-quiz-plan input[type="number"] { padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; color: #0f172a; background: #fff; }',
      '.al-quiz-plan input:focus-visible { outline: 2px solid #3b82f6; outline-offset: 1px; }',
      '.al-quiz-plan .al-qp-hint { margin: 0; font-size: 12px; font-weight: 600; color: #475569; }',
      '.al-quiz-plan .al-qp-hint.warn { color: #b45309; }',
      '.al-quiz-plan .al-qp-codemode { align-items: center; }',
      '.al-quiz-plan .al-qp-codemode select { flex: 1 1 auto; min-width: 0; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; font-size: 13px; color: #0f172a; background: #fff; }',
      '.al-quiz-plan .al-qp-codemode select:focus-visible { outline: 2px solid #3b82f6; outline-offset: 1px; }',
      'html.dark-mode .al-quiz-plan .al-qp-field { color: #9aa1a8; }',
      'html.dark-mode .al-quiz-plan input[type="number"] { background: #1a1c1f; border-color: #36393e; color: #e5e6e8; }',
      'html.dark-mode .al-quiz-plan .al-qp-hint { color: #9aa1a8; }',
      'html.dark-mode .al-quiz-plan .al-qp-codemode select { background: #1a1c1f; border-color: #36393e; color: #e5e6e8; }',
      '#quizPlanModal .modal-box { max-width: 560px; }',
      '#quizPlanModal #quizPlanHost { margin-top: 4px; }',
      '#quizPlanStatus { margin: 12px 0 0; min-height: 16px; font-size: 12px; font-weight: 600; color: #475569; }',
      '#quizPlanStatus.error { color: #b91c1c; }',
      'html.dark-mode #quizPlanStatus { color: #9aa1a8; }',
      'html.dark-mode #quizPlanStatus.error { color: #f87171; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  function typeField(key, label, value) {
    return '<label class="al-qp-field">' + esc(label)
      + '<input type="number" class="al-qp-type" data-type="' + key + '" min="0" max="' + MAX_ITEMS + '" value="' + clampInt(value, 0, MAX_ITEMS, 0) + '"></label>';
  }

  function syncHint(container) {
    var hint = container.querySelector('.al-qp-hint');
    if (!hint) return;
    var totalEl = container.querySelector('.al-qp-total');
    var total = clampInt(totalEl && totalEl.value, 1, MAX_ITEMS, 1);
    var sum = 0;
    container.querySelectorAll('.al-qp-type').forEach(function (el) { sum += clampInt(el.value, 0, MAX_ITEMS, 0); });
    hint.textContent = sum + ' of ' + total + ' item' + (total === 1 ? '' : 's') + ' selected';
    hint.classList.toggle('warn', sum > total);
    // The coding style only matters when coding items are requested.
    var codeEl = container.querySelector('.al-qp-type[data-type="code"]');
    var row = container.querySelector('.al-qp-codemode');
    if (row) row.hidden = clampInt(codeEl && codeEl.value, 0, MAX_ITEMS, 0) <= 0;
  }

  function render(container, opts) {
    if (!container || !global.document) return;
    opts = opts || {};
    injectStyles();
    var total = clampInt(opts.total, 1, MAX_ITEMS, 10);
    var types = opts.types || {};
    var codeMode = codingMode(opts.codeMode);

    var typesHtml = TYPE_LABELS.map(function (pair) {
      var key = pair[0];
      var fallback = key === 'mc' ? total : 0;
      return typeField(key, pair[1], types[key] != null ? types[key] : fallback);
    }).join('');

    var modeOptions = CODE_MODE_LABELS.map(function (pair) {
      return '<option value="' + pair[0] + '"' + (codeMode === pair[0] ? ' selected' : '') + '>' + esc(pair[1]) + '</option>';
    }).join('');

    container.classList.add('al-quiz-plan');
    container.innerHTML = ''
      + '<div class="al-qp-row">'
      +   '<label class="al-qp-field">Total items<input type="number" class="al-qp-total" min="1" max="' + MAX_ITEMS + '" value="' + total + '"></label>'
      +   '<div class="al-qp-types">' + typesHtml + '</div>'
      + '</div>'
      + '<label class="al-qp-codemode al-qp-field">Coding style<select class="al-qp-codemode-select">' + modeOptions + '</select></label>'
      + '<p class="al-qp-hint" aria-live="polite"></p>';

    if (container.dataset.alQpBound !== '1') {
      container.dataset.alQpBound = '1';
      container.addEventListener('input', function () { syncHint(container); });
      container.addEventListener('change', function () { syncHint(container); });
    }
    syncHint(container);
  }

  function read(container) {
    if (!container) return null;
    var totalEl = container.querySelector('.al-qp-total');
    var types = { mc: 0, tf: 0, sa: 0, code: 0 };
    container.querySelectorAll('.al-qp-type').forEach(function (el) {
      var key = String(el.getAttribute('data-type') || '');
      if (key in types) types[key] = clampInt(el.value, 0, MAX_ITEMS, 0);
    });
    var sum = types.mc + types.tf + types.sa + types.code;
    var total = clampInt(totalEl && totalEl.value, 1, MAX_ITEMS, sum || 1);
    var modeEl = container.querySelector('.al-qp-codemode-select');
    return { total: total, types: types, codeMode: codingMode(modeEl && modeEl.value), topics: [] };
  }

  function codingMode(value) {
    var s = String(value == null ? '' : value).toLowerCase().replace(/[\s_-]/g, '');
    if (s === 'io' || s === 'testcases' || s === 'testcase' || s === 'inputoutput') return 'io';
    if (s === 'mixed' || s === 'both' || s === 'any') return 'mixed';
    return 'completion';
  }

  function classify(value) {
    var s = String(value == null ? '' : value).toLowerCase().replace(/[\s_]/g, '');
    if (s === 'mc' || s === 'mcq' || s === 'multiple-choice' || s === 'multiplechoice' || s === 'multi-choice') return 'mc';
    if (s === 'tf' || s === 'true-false' || s === 'truefalse' || s === 'boolean') return 'tf';
    if (s === 'sa' || s === 'short-answer' || s === 'shortanswer' || s === 'short' || s === 'shorttext' || s === 'text') return 'sa';
    if (s === 'io' || s === 'input-output' || s === 'inputoutput' || s === 'testcases' || s === 'test-case' || s === 'testcase' || s === 'stdin' || s === 'stdout') return 'io';
    if (s === 'code' || s === 'coding' || s === 'code-output' || s === 'codeoutput' || s === 'completion') return 'code';
    return '';
  }

  function normOptions(options) {
    return (Array.isArray(options) ? options : []).map(function (o) { return String(o == null ? '' : o).trim(); });
  }

  function toBuilderItem(item, index) {
    if (!item || typeof item !== 'object') return null;
    var type = classify(item.type);
    var prompt = String(item.prompt == null ? '' : item.prompt).trim();
    if (!prompt) return null;
    var id = 'gen_' + Date.now().toString(36) + '_' + (index + 1);
    var topic = String(item.topic == null ? '' : item.topic).trim();

    if (type === 'mc') {
      var options = normOptions(item.options).filter(Boolean).slice(0, 4);
      if (options.length < 2) return null;
      while (options.length < 4) options.push('');
      var ci = Number(item.correctIndex);
      if (!Number.isInteger(ci) || ci < 0 || ci >= options.length || !options[ci]) {
        ci = options.findIndex(function (o) { return !!o; });
      }
      if (ci < 0) ci = 0;
      return { id: id, type: 'multiple-choice', prompt: prompt, points: 1, options: options, correctIndex: ci, answer: options[ci] || '', topic: topic };
    }

    if (type === 'tf') {
      if (item.answer === undefined || item.answer === null || item.answer === '') return null;
      var isFalse = item.answer === false || String(item.answer).trim().toLowerCase() === 'false';
      var answer = isFalse ? 'False' : 'True';
      return { id: id, type: 'true-false', prompt: prompt, points: 1, options: ['True', 'False'], answer: answer, correctIndex: isFalse ? 1 : 0, topic: topic };
    }

    if (type === 'sa') {
      var refAnswer = String(item.answer == null ? '' : item.answer).trim();
      if (!refAnswer) return null;
      return {
        id: id,
        type: 'short-answer',
        prompt: prompt,
        points: 1,
        options: [],
        correctIndex: 0,
        answer: refAnswer,
        // Keyword coverage is how the student grader scores free text; the
        // comma-separated reference answer becomes the keyword list on save.
        gradingMode: 'keyword',
        topic: topic
      };
    }

    if (type === 'io') {
      var program = String(item.code == null ? '' : item.code).trim();
      var rawCases = Array.isArray(item.cases) ? item.cases : [];
      var cases = [];
      rawCases.forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        var output = String(c.output == null ? '' : c.output).trim();
        if (!output) return;
        cases.push({
          input: String(c.input == null ? '' : c.input),
          output: output,
          visible: !!c.visible
        });
      });
      if (!prompt || !program || !cases.length) return null;
      // Only one example is ever shown to students; keep the first visible one.
      var anyVisible = false;
      cases.forEach(function (c, ci) {
        c.visible = !anyVisible && c.visible;
        if (c.visible) anyVisible = true;
        c.id = 'c' + (ci + 1);
      });
      return {
        id: id,
        type: 'code-output',
        prompt: prompt,
        points: 2,
        options: [],
        correctIndex: 0,
        code: program,
        starterCode: '',
        gradingKind: 'io',
        cases: cases,
        sampleInput: cases[0].input,
        sampleOutput: cases[0].output,
        gradingMode: 'io',
        gradingRule: { mode: 'code-io', passThreshold: 100 },
        backend: '8086',
        answer: 'auto: ' + cases.length + ' cases',
        topic: topic
      };
    }

    if (type === 'code') {
      var starter = String(item.starterCode == null ? '' : item.starterCode).trim();
      var code = String(item.code == null ? '' : item.code).trim();
      var expectedOutput = String(item.expectedOutput == null ? '' : item.expectedOutput).trim();
      if (!starter || !code || !expectedOutput || starter.indexOf('____') === -1) return null;
      return {
        id: id,
        type: 'code-output',
        prompt: prompt,
        points: 2,
        options: [],
        correctIndex: 0,
        code: code,
        starterCode: starter,
        gradingKind: 'completion',
        expectedCode: code,
        expectedOutput: expectedOutput,
        sampleInput: String(item.sampleInput == null ? '' : item.sampleInput),
        sampleOutput: expectedOutput,
        gradingMode: 'completion',
        gradingRule: { mode: 'code-completion', passThreshold: 100 },
        backend: '8086',
        answer: 'auto: completion',
        topic: topic
      };
    }

    return null;
  }

  function toBuilderItems(questions) {
    var items = [];
    var counts = { mc: 0, tf: 0, sa: 0, code: 0 };
    var skipped = 0;
    (Array.isArray(questions) ? questions : []).forEach(function (question, index) {
      var item = toBuilderItem(question, index);
      if (!item) { skipped++; return; }
      if (item.type === 'multiple-choice') counts.mc++;
      else if (item.type === 'true-false') counts.tf++;
      else if (item.type === 'short-answer') counts.sa++;
      else counts.code++;
      items.push(item);
    });
    return { items: items, counts: counts, skipped: skipped };
  }

  function describeCounts(counts) {
    return counts.mc + ' MC · ' + counts.tf + ' T/F · ' + counts.sa + ' short · ' + counts.code + ' coding';
  }

  // ---- shared generation pipeline ----
  // Tries the AI endpoint first, then the caller's offline mapper. Always
  // reports which path ran and, when it fell back, why — never silently.
  // opts: { material, plan, offline(plan) -> { questions, notice } }
  function generateQuizItems(opts) {
    opts = opts || {};
    var plan = opts.plan || { total: 0, types: { mc: 0, tf: 0, sa: 0, code: 0 }, topics: [] };
    var offlineRun = function (reason) {
      if (typeof opts.offline !== 'function') {
        return { questions: [], notice: '', viaAI: false, reason: reason || 'no offline generator was provided' };
      }
      var offline = opts.offline(plan) || {};
      return {
        questions: Array.isArray(offline.questions) ? offline.questions : [],
        notice: offline.notice || '',
        viaAI: false,
        reason: reason || ''
      };
    };
    var AI = global.AssemblyLabAI;
    if (!(AI && typeof AI.generateQuiz === 'function' && opts.material)) {
      return Promise.resolve(offlineRun(
        !opts.material ? 'there was no source material to send' : 'the AI client is not available on this page'
      ));
    }
    return AI.generateQuiz(opts.material, plan).then(function (aiItems) {
      if (!aiItems || !aiItems.length) {
        return offlineRun('the AI returned no questions for this material');
      }
      var mapped = toBuilderItems(aiItems);
      if (!mapped.items.length) {
        return offlineRun('the AI reply did not contain usable quiz items');
      }
      var msg = 'AI drafted ' + mapped.items.length + ' item' + (mapped.items.length === 1 ? '' : 's')
        + ' (' + describeCounts(mapped.counts) + ').';
      if (mapped.skipped) msg += ' ' + mapped.skipped + ' skipped.';
      var dropped = typeof AI.lastDropped === 'function' ? AI.lastDropped() : 0;
      if (dropped) msg += ' ' + dropped + ' coding item(s) dropped: their reference program did not pass.';
      var via = typeof AI.provenance === 'function' ? AI.provenance() : '';
      return { questions: mapped.items, notice: via ? msg + ' Model: ' + via + '.' : msg, viaAI: true, reason: '' };
    }, function (err) {
      var reason = (AI && typeof AI.describeFailure === 'function') ? AI.describeFailure(err) : ((err && err.message) || 'the AI request failed');
      var guestQuota = !!(err && String(err.code || '') === 'guest_daily_quota');
      var fallen = offlineRun(reason);
      if (guestQuota && fallen) fallen.guestQuota = true;
      return fallen;
    });
  }

  // ---- shared generate-quiz modal ----
  // Pages provide this markup contract (see teacherLesson.html / teacherSeries-build.html):
  //   #quizPlanModal #quizPlanTitle #quizPlanSubtitle #quizPlanHost
  //   #quizPlanStatus #quizPlanCancelBtn #quizPlanGenerateBtn
  var modalSettings = null;

  function modalEls() {
    return {
      modal: document.getElementById('quizPlanModal'),
      title: document.getElementById('quizPlanTitle'),
      subtitle: document.getElementById('quizPlanSubtitle'),
      host: document.getElementById('quizPlanHost'),
      status: document.getElementById('quizPlanStatus'),
      generate: document.getElementById('quizPlanGenerateBtn'),
      cancel: document.getElementById('quizPlanCancelBtn')
    };
  }

  function setModalStatus(message, isError) {
    var status = modalEls().status;
    if (!status) return;
    status.textContent = message || '';
    status.classList.toggle('error', !!isError);
  }

  function closeModal() {
    var els = modalEls();
    if (els.modal) els.modal.classList.add('hidden');
    setModalStatus('', false);
    modalSettings = null;
  }

  function openModal(settings) {
    var els = modalEls();
    if (!els.modal || !els.host) return false;
    bindModalChrome();
    modalSettings = settings || {};
    var total = clampInt(modalSettings.total, 1, MAX_ITEMS, 10);
    if (els.title) els.title.textContent = modalSettings.title || 'Generate quiz';
    if (els.subtitle) els.subtitle.textContent = modalSettings.subtitle || '';
    setModalStatus('', false);
    render(els.host, {
      total: total,
      types: modalSettings.types || { mc: total, tf: 0, sa: 0, code: 0 },
      codeMode: modalSettings.codeMode
    });
    if (els.generate) els.generate.disabled = false;
    els.modal.classList.remove('hidden');
    try { if (els.generate) els.generate.focus(); } catch (err) {}
    return true;
  }

  function confirmModal() {
    var els = modalEls();
    var settings = modalSettings;
    if (!els.host || !settings) return;
    var plan = read(els.host);
    var sum = plan ? (plan.types.mc + plan.types.tf + plan.types.sa + plan.types.code) : 0;
    if (!plan || sum <= 0) { setModalStatus('Set at least one question type before generating.', true); return; }

    if (els.generate) els.generate.disabled = true;
    setModalStatus('Drafting questions...', false);
    generateQuizItems({ material: settings.material, plan: plan, offline: settings.offline }).then(function (result) {
      if (!result.questions.length) {
        if (els.generate) els.generate.disabled = false;
        setModalStatus('Nothing could be drafted. ' + (result.reason ? 'AI was unusable because ' + result.reason + '. ' : '') + 'Add a few lessons with questions first.', true);
        if (result.guestQuota && global.AssemblyLabGuest && typeof global.AssemblyLabGuest.gate === 'function') {
          global.AssemblyLabGuest.gate('keep generating quizzes with AI');
        }
        return;
      }
      // Always tell the builder which path produced these items.
      var notice;
      if (result.viaAI) {
        notice = result.notice;
      } else {
        notice = 'These are OFFLINE drafts, not AI questions — the AI was unusable because '
          + (result.reason || 'of an unknown reason') + '. ' + (result.notice || '');
      }
      try {
        var payload = { title: settings.quizTitle || 'Generated Quiz', questions: result.questions };
        if (settings.sourceSeriesId) payload.source_series_id = settings.sourceSeriesId;
        global.sessionStorage.setItem('al_generated_quiz', JSON.stringify(payload));
        if (settings.sourceSeriesId || settings.sourceLessonId) {
          global.sessionStorage.setItem('al_generated_source', settings.sourceSeriesId || settings.sourceLessonId);
        }
        global.sessionStorage.setItem('al_generated_notice', notice);
        global.sessionStorage.setItem('al_generated_via', result.viaAI ? 'ai' : 'offline');
      } catch (err) { /* storage blocked: still open the builder */ }
      global.location.href = settings.fromSeries
        ? 'teacherQuiz-create.html?fromSeries=1'
        : 'teacherQuiz-create.html?fromLesson=1';
    });
  }

  function bindModalChrome() {
    var els = modalEls();
    if (!els.modal || els.modal.dataset.alQpModalBound === '1') return;
    els.modal.dataset.alQpModalBound = '1';
    if (els.cancel) els.cancel.addEventListener('click', closeModal);
    if (els.generate) els.generate.addEventListener('click', function () { confirmModal(); });
    els.modal.addEventListener('mousedown', function (event) {
      if (event.target === els.modal) closeModal();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && els.modal && !els.modal.classList.contains('hidden')) closeModal();
    });
  }

  global.AssemblyLabQuizPlan = {
    render: render,
    read: read,
    toBuilderItems: toBuilderItems,
    generateQuizItems: generateQuizItems,
    openModal: openModal,
    closeModal: closeModal,
    MAX_ITEMS: MAX_ITEMS
  };
})(typeof window !== 'undefined' ? window : globalThis);
