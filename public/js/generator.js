/* AssemblyLab generator.js — L1 reuse + L2 topic bank (offline, no API key)
 * Used by teacher lesson/quiz pages. Pure functions, no DOM required.
 * Schema-compatible with lessons.lesson_content and quizzes.questions.
 */
(function (global) {
  'use strict';

  var BLOOM_WEIGHT = { remember: 0.8, understand: 1.0, apply: 1.3, analyze: 1.6, evaluate: 1.8, create: 2.0 };

  function normBloom(v) {
    var k = String(v || 'remember').toLowerCase();
    return BLOOM_WEIGHT[k] != null ? k : 'remember';
  }

  // ---- L1: lesson_content[] -> quiz questions[] ----
  function lessonToQuizQuestions(lessonContent, opts) {
    opts = opts || {};
    var out = [];
    (lessonContent || []).forEach(function (sec, idx) {
      var inter = sec.interaction || { type: 'none' };
      var type = String(inter.type || 'none');
      var title = String(sec.title || ('Step ' + (idx + 1)));
      if (type === 'mcq') {
        var options = Array.isArray(inter.options) ? inter.options.slice() : [];
        if (options.filter(function (o) { return String(o || '').trim(); }).length < 2) return;
        out.push({
          id: 'q_lesson_' + (idx + 1),
          type: 'multiple-choice',
          prompt: String(inter.prompt || title),
          points: 1,
          options: options,
          correctIndex: Number(inter.correctIndex || 0) || 0,
          answer: '',
          gradingMode: 'exact',
          code: '',
          fromLesson: sec.content_id || ('slide_' + (idx + 1))
        });
      } else if (type === 'fill_blank') {
        out.push({
          id: 'q_lesson_' + (idx + 1),
          type: 'code-snippet',
          prompt: String(inter.prompt || title),
          points: 2,
          code: String(inter.codeTemplate || ''),
          answer: String(inter.answer || ''),
          correctAnswer: String(inter.answer || ''),
          gradingMode: 'exact',
          options: [],
          fromLesson: sec.content_id || ('slide_' + (idx + 1))
        });
      } else if (type === 'flag_toggle') {
        var exp = inter.expected || { zf: false, cf: false, sf: false };
        var label = 'ZF=' + (exp.zf ? 1 : 0) + ',CF=' + (exp.cf ? 1 : 0) + ',SF=' + (exp.sf ? 1 : 0);
        out.push({
          id: 'q_lesson_' + (idx + 1),
          type: 'multiple-choice',
          prompt: String(inter.prompt || title) + ' (flags?)',
          points: 1,
          options: [label, 'ZF=0,CF=0,SF=0', 'ZF=1,CF=0,SF=0', 'ZF=0,CF=1,SF=1'],
          correctIndex: 0,
          answer: '',
          gradingMode: 'exact',
          code: '',
          fromLesson: sec.content_id || ('slide_' + (idx + 1))
        });
      }
    });
    return out;
  }

  // ---- L2: topic bank -> lesson_content[] draft ----
  var TOPIC_BANK = {
    'registers': {
      title: 'AX/BX/CX/DX Register Basics', blurb: 'AX is the accumulator. BX base, CX counter, DX data.',
      examples: ['MOV AX, 0005H', 'MOV BX, AX'],
      checks: [
        { bloom: 'remember', prompt: 'Which register is the accumulator?', options: ['AX', 'BX', 'CX'], correct: 0 },
        { bloom: 'apply', prompt: 'Load AX with 10H', template: 'MOV AX, 10H', answer: 'MOV AX, 10H' }
      ]
    },
    'mov': {
      title: 'MOV Instruction', blurb: 'MOV copies data. MOV AX, 5 puts 5 into AX.',
      examples: ['MOV AX, 5', 'MOV BX, AX'],
      checks: [
        { bloom: 'understand', prompt: 'What does MOV AX, 5 do?', options: ['Copies 5 into AX', 'Adds 5 to AX', 'Jumps to AX'], correct: 0 },
        { bloom: 'apply', prompt: 'Copy BX into AX', template: 'MOV AX, BX', answer: 'MOV AX, BX' }
      ]
    },
    'addsub': {
      title: 'ADD / SUB Arithmetic', blurb: 'ADD AX,BX adds. SUB sets ZF/CF/SF flags.',
      examples: ['MOV AX, 2', 'MOV BX, 3', 'ADD AX, BX'],
      checks: [
        { bloom: 'apply', prompt: 'AX=2,BX=3. After ADD AX,BX, AX=?', template: 'ADD AX, BX ; AX=?', answer: '5' },
        { bloom: 'analyze', prompt: 'After CMP AX,BX with AX=3,BX=5, which flags?', flags: { zf: false, cf: true, sf: true } }
      ]
    },
    'flags': {
      title: 'CMP and CPU Flags', blurb: 'CMP subtracts internally, updates ZF/CF/SF without storing.',
      examples: ['CMP AX, BX'],
      checks: [
        { bloom: 'analyze', prompt: 'AX=3,BX=5 after CMP AX,BX. Flags?', flags: { zf: false, cf: true, sf: true } },
        { bloom: 'remember', prompt: 'ZF=1 means?', options: ['Result zero', 'Carry occurred', 'Negative result'], correct: 0 }
      ]
    },
    'jumps': {
      title: 'JMP / JZ / JNZ', blurb: 'JMP always jumps. JZ jumps if ZF=1. JNZ if ZF=0.',
      examples: ['CMP AX, BX', 'JZ EQUAL', 'JMP DONE'],
      checks: [
        { bloom: 'understand', prompt: 'JZ jumps when?', options: ['ZF=1', 'CF=1', 'Always'], correct: 0 }
      ]
    },
    'loop': {
      title: 'LOOP with CX', blurb: 'LOOP decrements CX and jumps if CX!=0. Missing DEC/LOOP = infinite.',
      examples: ['MOV CX, 5', 'TOP:', 'LOOP TOP'],
      checks: [
        { bloom: 'analyze', prompt: 'Why is MOV CX,5 / TOP: / JMP TOP infinite?', options: ['Missing DEC CX / LOOP', 'Wrong register', 'Stack overflow'], correct: 0 }
      ]
    },
    'stack': {
      title: 'Stack PUSH / POP', blurb: 'PUSH saves, POP restores. LIFO.',
      examples: ['PUSH AX', 'POP BX'],
      checks: [
        { bloom: 'remember', prompt: 'Stack order is?', options: ['LIFO', 'FIFO', 'Random'], correct: 0 }
      ]
    },
    'int21': {
      title: 'INT 21h Output', blurb: 'DOS print via AH=09h/02h then INT 21h.',
      examples: ['MOV AH, 09h', 'INT 21h'],
      checks: [
        { bloom: 'remember', prompt: 'INT 21h with AH=09h does?', options: ['Print string', 'Read key', 'Halt'], correct: 0 }
      ]
    }
  };

  function topicKeys() { return Object.keys(TOPIC_BANK); }

  function generateLessonDraft(topicKey, blooms, count) {
    var t = TOPIC_BANK[String(topicKey || '').toLowerCase()] || TOPIC_BANK.registers;
    var want = Math.max(2, Math.min(6, Number(count || 3) || 3));
    var bloomsNorm = (blooms && blooms.length ? blooms : ['remember', 'understand', 'apply']).map(normBloom);
    var sections = [];
    for (var i = 0; i < want; i++) {
      var bloom = bloomsNorm[i % bloomsNorm.length];
      var check = (t.checks || [])[i % Math.max(1, t.checks.length)] || null;
      var sec = {
        content_id: 'gen_' + Date.now() + '_' + (i + 1),
        title: t.title + ' — Part ' + (i + 1),
        content: t.blurb + (t.examples[i % t.examples.length] ? '\n\nExample:\n' + t.examples[i % t.examples.length] : ''),
        contentOrder: i + 1,
        bloomLevel: bloom,
        bloomWeight: BLOOM_WEIGHT[bloom] || 1,
        interaction: { type: 'none' }
      };
      if (check) {
        if (check.options) {
          sec.interaction = { type: 'mcq', prompt: check.prompt, options: check.options.slice(), correctIndex: check.correct || 0 };
        } else if (check.flags) {
          sec.interaction = { type: 'flag_toggle', prompt: check.prompt, expected: check.flags };
        } else {
          sec.interaction = { type: 'fill_blank', prompt: check.prompt, codeTemplate: check.template || '', answer: check.answer || '' };
        }
      }
      sections.push(sec);
    }
    return sections;
  }

  // slides[] (teacherLesson-create inline shape) -> same lesson_content
  function slidesToLessonContent(slides) {
    return (slides || []).map(function (s, idx) {
      var bloom = normBloom(s.bloom);
      var base = { content_id: 'slide_' + (idx + 1), title: String(s.title || ('Slide ' + (idx + 1))), contentOrder: idx + 1, bloomLevel: bloom, bloomWeight: BLOOM_WEIGHT[bloom] };
      if (s.type === 'quiz') {
        base.content = String(s.quizQuestion || s.content || base.title);
        base.interaction = { type: 'mcq', prompt: String(s.quizQuestion || ''), options: (s.options || []).slice(), correctIndex: Number(s.correctIndex || 0) || 0 };
      } else if (s.type === 'code') {
        base.content = String(s.codeTask || s.content || base.title);
        base.interaction = { type: 'fill_blank', prompt: String(s.codeTask || ''), codeTemplate: String(s.codeExpected || ''), answer: String(s.codeExpected || '') };
      } else {
        base.content = String(s.content || '');
        base.interaction = { type: 'none' };
      }
      return base;
    });
  }

  global.AssemblyLabGenerator = {
    lessonToQuizQuestions: lessonToQuizQuestions,
    generateLessonDraft: generateLessonDraft,
    slidesToLessonContent: slidesToLessonContent,
    topicKeys: topicKeys,
    TOPIC_BANK: TOPIC_BANK
  };
})(typeof window !== 'undefined' ? window : globalThis);
