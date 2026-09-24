/* AssemblyLab lesson-import.js — PDF/text -> bite-size slides with 5+ auto questions
 * Client-only (pdf.js CDN optional, paste fallback). Teacher reviews all drafts.
 * Slides shape matches teacherLesson-create inline: {type,title,content,code,bloom,options,correctIndex,quizQuestion,codeTask,codeBlank,codeExpected}
 */
(function (global) {
  'use strict';

  function cleanText(t) {
    return String(t || '').replace(/\r/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  function splitSections(text, maxSections) {
    const t = cleanText(text);
    if (!t) return [];
    maxSections = Math.max(2, Math.min(8, Number(maxSections || 5) || 5));
    // Prefer headings (lines < 60 chars, title case / numbered), else paragraph chunks.
    const paras = t.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
    if (paras.length <= 1) {
      // single blob: split by sentences into chunks
      const sents = t.replace(/\n/g, ' ').split(/(?<=[.!?])\s+/).filter(Boolean);
      const per = Math.max(3, Math.ceil(sents.length / maxSections));
      const out = [];
      for (let i = 0; i < sents.length && out.length < maxSections; i += per) {
        out.push({ title: 'Part ' + (out.length + 1), content: sents.slice(i, i + per).join(' ') });
      }
      return out;
    }
    const per = Math.max(1, Math.ceil(paras.length / maxSections));
    const out = [];
    for (let i = 0; i < paras.length && out.length < maxSections; i += per) {
      const chunk = paras.slice(i, i + per).join('\n\n');
      const firstLine = (paras[i] || '').split('\n')[0] || '';
      const title = firstLine.length <= 70 ? firstLine.replace(/^\d+[\).\s]*/, '').slice(0, 60) : ('Part ' + (out.length + 1));
      out.push({ title: title, content: chunk.slice(0, 1200) });
    }
    return out;
  }

  function keyTerms(text, n) {
    const stop = new Set(('the,a,an,and,or,of,to,in,on,for,with,by,as,at,from,that,this,these,those,is,are,was,were,be,been,will,can,used,use,using,into,each,when,which,also,its,it,you,your,all,any,one,two,than,then,there,their,register,memory,data,code').split(','));
    const words = String(text || '').replace(/[^A-Za-z0-9_ ]/g, ' ').split(/\s+/).map(w => w.trim()).filter(w => w.length >= 4 && !stop.has(w.toLowerCase()));
    const freq = {};
    words.forEach(w => { const k = w.toUpperCase(); freq[k] = (freq[k] || 0) + 1; });
    return Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, Math.max(3, n || 6));
  }

  function distractors(term, pool) {
    const out = [];
    const cands = (pool || []).filter(t => t !== term);
    for (const c of cands) { if (out.length >= 2) break; out.push(c); }
    const fallbacks = ['AX', 'BX', 'CX', 'DX', 'MOV', 'ADD', 'CMP', 'LOOP', 'STACK', 'INT 21h', 'ZF', 'CF', 'MEMORY'];
    for (const f of fallbacks) { if (out.length >= 2) break; if (f !== term && out.indexOf(f) === -1) out.push(f); }
    return out.slice(0, 2);
  }

  // Build 5+ question slides from sections. Mix: concept slides carry content,
  // quiz slides carry one MCQ each. Minimum total questions enforced.
  function buildSlides(sections, minQuestions) {
    minQuestions = Math.max(5, Number(minQuestions || 5) || 5);
    const slides = [];
    const pool = [];
    sections.forEach(s => keyTerms(s.content, 4).forEach(t => { if (pool.indexOf(t) === -1) pool.push(t); }));
    let qCount = 0;
    sections.forEach((s, si) => {
      // concept slide with the content
      slides.push({ type: 'concept', title: s.title || ('Part ' + (si + 1)), content: s.content, code: '', bloom: 'Remember', options: ['', '', ''], correctIndex: 0, quizQuestion: '', codeTask: '', codeExpected: '', codeBlank: '' });
      // 1-2 quiz slides per section
      const terms = keyTerms(s.content, 3);
      const nq = si === 0 ? 2 : 1;
      for (let k = 0; k < nq; k++) {
        const term = terms[k % Math.max(1, terms.length)] || ('Concept ' + (si + 1));
        const opts = [term].concat(distractors(term, pool)).slice(0, 3);
        // shuffleish: keep correct at 0 for teacher to verify (they must review anyway)
        slides.push({ type: 'quiz', title: 'Check: ' + (s.title || ('Part ' + (si + 1))), content: '', code: '', bloom: 'Remember', options: opts.concat(['', '', '']).slice(0, 3), correctIndex: 0, quizQuestion: 'Which term best completes the idea: "' + String(s.content).split(/(?<=[.!?])\s+/)[0].slice(0, 90) + '" → ' + term + '?', codeTask: '', codeExpected: '', codeBlank: '' });
        qCount++;
      }
    });
    // top-up to minimum with generic checks from pool
    let gi = 0;
    while (qCount < minQuestions) {
      const term = pool[gi % Math.max(1, pool.length)] || 'AX';
      slides.push({ type: 'quiz', title: 'Quick check ' + (qCount + 1), content: '', code: '', bloom: 'Remember', options: [term].concat(distractors(term, pool)).concat(['', '', '']).slice(0, 3), correctIndex: 0, quizQuestion: 'Select the correct term: ' + term, codeTask: '', codeExpected: '', codeBlank: '' });
      qCount++; gi++;
    }
    return { slides, questionCount: qCount };
  }

  async function extractPdf(file) {
    if (!global.pdfjsLib) throw new Error('PDF engine not loaded (CDN). Paste text instead.');
    const buf = await file.arrayBuffer();
    const pdf = await global.pdfjsLib.getDocument({ data: buf }).promise;
    let text = '';
    const n = Math.min(pdf.numPages, 30);
    for (let p = 1; p <= n; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      text += tc.items.map(it => it.str).join(' ') + '\n\n';
    }
    return cleanText(text);
  }

  // Generic fallback checks (rotated by offset so generated bites differ).
  // Correct answer is always option 0 — teacher must review before publishing.
  var GENERIC_CHECKS = [
    { prompt: 'Which register is the accumulator in 8086?', options: ['AX', 'BX', 'CX'] },
    { prompt: 'What does MOV AX, 5 do?', options: ['Copies 5 into AX', 'Adds 5 to AX', 'Jumps to address 5'] },
    { prompt: 'After ADD AX, BX, where is the result stored?', options: ['AX', 'BX', 'CX'] },
    { prompt: 'CMP AX, BX updates which flags?', options: ['ZF, CF, SF', 'AX, BX', 'SP, BP'] },
    { prompt: 'JZ jumps when which flag is set?', options: ['ZF=1', 'CF=1', 'Always jumps'] },
    { prompt: 'LOOP uses which register as its counter?', options: ['CX', 'DX', 'SI'] },
    { prompt: 'PUSH AX followed by POP BX leaves BX equal to?', options: ['The pushed AX value', 'Zero', 'The stack pointer'] },
    { prompt: 'INT 21h with AH=09h is used to?', options: ['Print a string', 'Read a key', 'Halt the CPU'] },
    { prompt: 'ZF=1 means the last result was?', options: ['Zero', 'Negative', 'Carry'] },
    { prompt: 'Which instruction copies BX into AX?', options: ['MOV AX, BX', 'ADD AX, BX', 'CMP AX, BX'] },
    { prompt: 'Stack order in 8086 is?', options: ['LIFO', 'FIFO', 'Random'] },
    { prompt: 'HLT tells the CPU to?', options: ['Halt', 'Jump', 'Print'] }
  ];

  function mcqSlide(prompt, correct, pool) {
    var opts = [correct].concat(distractors(correct, pool || [])).concat(['', '', '']).slice(0, 3);
    return { type: 'quiz', title: '', content: '', code: '', bloom: 'Remember', options: opts, correctIndex: 0, quizQuestion: prompt, codeTask: '', codeExpected: '', codeBlank: '' };
  }

  // expandQuestions(contentText, codeText, minCount, offset) -> [slides]
  // Drafts minCount (5+) question slides from one bite-size content block:
  // cloze MCQs from its sentences first, then one code question if an example
  // exists, then generic checks rotated by offset. Appends nothing itself.
  function expandQuestions(contentText, codeText, minCount, offset) {
    minCount = Math.max(5, Number(minCount || 5) || 5);
    offset = Number(offset || 0) || 0;
    var content = cleanText(contentText);
    var code = String(codeText || '').trim();
    var out = [];
    var pool = keyTerms(content + ' ' + code, 10);
    var sents = content.replace(/\n/g, ' ').split(/(?<=[.!?])\s+/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 25; });
    var terms = keyTerms(content, 8);
    var used = 0;
    for (var i = 0; i < sents.length && out.length < minCount; i++) {
      var term = null;
      for (var t = 0; t < terms.length; t++) {
        if (sents[i].toUpperCase().indexOf(terms[t]) !== -1) { term = terms[t]; break; }
      }
      if (!term) continue;
      var blanked = sents[i].replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '____');
      out.push(mcqSlide('Complete the idea: "' + blanked.slice(0, 140) + '"', term, pool));
      used++;
    }
    if (code && out.length < minCount) {
      var firstLine = code.split('\n').map(function (l) { return l.trim(); }).filter(Boolean)[0] || '';
      if (firstLine) {
        // Draft it as fill-in-the-blank: blank out the first operand so the
        // student completes the instruction instead of retyping the whole line.
        var parts = firstLine.match(/^(\s*[A-Za-z][A-Za-z0-9]*\s+)([A-Za-z0-9]+)([\s\S]*)$/);
        var blankLine = parts ? (parts[1] + '__' + parts[3]) : '';
        var blankAnswer = parts ? parts[2] : '';
        out.push({ type: 'code', title: '', content: '', code: '', bloom: 'Remember', options: ['', '', ''], correctIndex: 0, quizQuestion: '', codeTask: 'Complete the example instruction from this lesson.', codeBlank: blankLine, codeExpected: blankAnswer || firstLine });
      }
    }
    var gi = offset;
    var guard = 0;
    while (out.length < minCount && guard++ < 40) {
      var g = GENERIC_CHECKS[gi % GENERIC_CHECKS.length];
      out.push(mcqSlide(g.prompt, g.options[0], g.options.slice(1).concat(pool)));
      gi++;
    }
    return out;
  }

  global.AssemblyLabImport = { cleanText, splitSections, buildSlides, expandQuestions, extractPdf };
})(typeof window !== 'undefined' ? window : globalThis);
