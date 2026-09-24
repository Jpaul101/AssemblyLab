/* Teacher Reports v2 — topics group bites; only quizzes go Missing.
 * List-first: Lessons tab = topic cards, Quizzes tab = quiz cards.
 * Click a card -> sub-view matrix for that item. Student click -> drawer.
 */
(function () {
'use strict';
var el = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
var S = {
  user: null, classes: [], classId: '', roster: null, names: {},
  topics: [], standalone: [], quizzes: [],
  prog: {}, quiz: {}, assignByQuiz: {}, assignByTopic: {},
  tab: 'lessons', search: '', openTopic: '', openQuiz: ''
};
function fb(m, e) { var n = el('reportFeedback'); if (n) { n.textContent = m || ''; n.style.color = e ? '#b91c1c' : '#0f766e'; } }
function pctOf(a) {
  var d = Number(a.percent);
  if (Number.isFinite(d)) return Math.max(0, Math.min(100, Math.round(d)));
  var s = Number(a.score);
  if (Number.isFinite(s)) return Math.max(0, Math.min(100, Math.round(s <= 1 ? s * 100 : s)));
  var en = Number(a.earnedPoints), to = Number(a.totalPoints);
  return to > 0 ? Math.max(0, Math.min(100, Math.round((en / to) * 100))) : null;
}
function sc(p) {
  if (p == null) return 'value-missing';
  if (window.AssemblyLabGrading.isPass(p)) return 'value-positive';
  if (p >= 40) return 'value-warning';
  return 'value-danger';
}
function lk(sid, lid) { return sid + '|' + lid; }
function qk(sid, qid) { return sid + '|' + qid; }
function visIds() {
  var profs = ((S.roster && S.roster.profiles) || []);
  var q = (S.search || '').trim().toLowerCase();
  if (!q) return profs.map(function (p) { return p.id; });
  return profs.map(function (p) { return p.id; }).filter(function (id) {
    return ((S.names[id] || '').toLowerCase().indexOf(q) !== -1);
  });
}
//P2
function setTab(t) {
  S.tab = t; S.openTopic = ''; S.openQuiz = '';
  var bl = el('tabBtnLessons'), bq = el('tabBtnQuizzes');
  var pl = el('panelLessons'), pq = el('panelQuizzes');
  var lon = t === 'lessons';
  if (bl) { bl.classList.toggle('is-active', lon); bl.setAttribute('aria-selected', lon ? 'true' : 'false'); }
  if (bq) { bq.classList.toggle('is-active', !lon); bq.setAttribute('aria-selected', !lon ? 'true' : 'false'); }
  if (pl) pl.style.display = lon ? 'block' : 'none';
  if (pq) pq.style.display = lon ? 'none' : 'block';
  renderAll();
}
function topicAvg(topic, sid) {
  var bites = topic.bites || [], sum = 0, n = 0, done = 0;
  bites.forEach(function (b) {
    var r = S.prog[lk(sid, b.id)];
    if (!r) return;
    sum += Number(r.progress_percent || 0); n++;
    if (r.completed) done++;
  });
  if (!n) return { avg: 0, done: 0, total: bites.length, started: false };
  return { avg: Math.round(sum / n), done: done, total: bites.length, started: true };
}
function renderKpis() {
  var ids = visIds();
  var cls = '';
  S.classes.forEach(function (c) { if (String(c.id) === String(S.classId)) cls = c.title || 'Class'; });
  el('kpiClass').textContent = cls || '—';
  el('kpiCompletion').textContent = String(S.topics.length + S.standalone.length);
  el('kpiQuiz').textContent = String(S.quizzes.length);
  el('kpiStudents').textContent = String(ids.length);
  el('rosterCount').textContent = String(ids.length);
  el('tabCountLessons').textContent = String(S.topics.length + S.standalone.length);
  el('tabCountQuizzes').textContent = String(S.quizzes.length);
}
//P3
function itemCard(o) {
  return '<li><span class="roster-avatar" aria-hidden="true"><i class="fa-solid ' + o.icon + '"></i></span>'
    + '<span><span class="who">' + esc(o.title) + '</span><br><span class="what">' + esc(o.sub) + '</span></span>'
    + '<a href="#" data-open="' + o.kind + ':' + esc(o.id) + '">' + esc(o.cta) + '</a></li>';
}
function renderLessonView() {
  var listW = el('lessonListWrap'), detW = el('lessonDetailWrap');
  var topic = null, i;
  for (i = 0; i < S.topics.length; i++) { if (String(S.topics[i].id) === String(S.openTopic)) topic = S.topics[i]; }
  var solo = null;
  for (i = 0; i < S.standalone.length; i++) { if (String(S.standalone[i].id) === String(S.openTopic)) solo = S.standalone[i]; }
  var cur = topic || solo;
  if (!cur) {
    if (detW) detW.hidden = true;
    if (listW) listW.hidden = false;
    var cards = S.topics.map(function (t) {
      var ids = visIds(), done = 0;
      ids.forEach(function (sid) { var a = topicAvg(t, sid); if (a.started && a.done >= a.total) done++; });
      return itemCard({ icon: 'fa-book-open', title: t.title || 'Topic', sub: (t.bites || []).length + ' bite-size lessons · ' + done + '/' + ids.length + ' finished', kind: 'topic', id: t.id, cta: 'Open progress' });
    });
    var soloCards = (S.standalone || []).map(function (b) {
      var ids2 = visIds(), done2 = 0;
      ids2.forEach(function (sid) { var r = S.prog[lk(sid, b.id)]; if (r && r.completed) done2++; });
      return itemCard({ icon: 'fa-file-lines', title: b.title || 'Lesson', sub: 'Single lesson · ' + done2 + '/' + ids2.length + ' finished', kind: 'topic', id: b.id, cta: 'Open progress' });
    });
    el('reportItemList').innerHTML = (cards.concat(soloCards).join('')) || '<li class="status-note">No lessons posted to this class yet.</li>';
    return;
  }
  if (listW) listW.hidden = true;
  if (detW) detW.hidden = false;
  el('lessonBackLabel').textContent = 'Back to lessons';
  var bites = topic ? (topic.bites || []) : [solo];
  var ids = visIds();
  var started = 0, finished = 0;
  ids.forEach(function (sid) {
    var any = false, all = bites.length > 0;
    bites.forEach(function (b) {
      var r = S.prog[lk(sid, b.id)];
      if (r) any = true;
      if (!r || !r.completed) all = false;
    });
    if (any) started++;
    if (all && bites.length) finished++;
  });
  el('lessonDetailMeta').textContent = (topic ? (topic.title || 'Topic') : (solo.title || 'Lesson')) + ' · ' + finished + '/' + ids.length + ' finished · ' + started + ' started';
  var head = '<thead><tr><th class="sticky-col">Student</th>' + bites.map(function (b) {
    return '<th title="' + esc(b.title || '') + '">' + esc(b.title || 'Lesson') + '</th>';
  }).join('') + '</tr></thead>';
  var body = '<tbody>' + ids.map(function (sid) {
    var tds = bites.map(function (b) {
      var r = S.prog[lk(sid, b.id)];
      if (!r) return '<td><span class="prog-meta">Not started</span></td>';
      if (r.completed) return '<td><span class="cell-done">✓ Completed</span></td>';
      var p = Math.max(0, Math.min(100, Number(r.progress_percent || 0)));
      return '<td><div class="prog-bar" role="img" aria-label="' + p + ' percent"><div class="prog-fill" style="width:' + p + '%"></div></div><span class="prog-meta">' + p + '%</span></td>';
    }).join('');
    return '<tr><th><a href="#" data-student="' + esc(sid) + '" style="color:inherit;text-decoration:none;">' + esc(S.names[sid] || 'Student') + '</a></th>' + tds + '</tr>';
  }).join('') + '</tbody>';
  el('lessonMatrix').innerHTML = ids.length ? head + body : '<tbody><tr><td class="status-note">No students match.</td></tr></tbody>';
}
//P4
function renderQuizView() {
  var listW = el('quizListWrap'), detW = el('quizDetailWrap');
  var quiz = null;
  for (var i = 0; i < S.quizzes.length; i++) { if (String(S.quizzes[i].id) === String(S.openQuiz)) quiz = S.quizzes[i]; }
  if (!quiz) {
    if (detW) detW.hidden = true;
    if (listW) listW.hidden = false;
    el('reportQuizList').innerHTML = S.quizzes.map(function (q) {
      var ids = visIds(), graded = 0, miss = 0, sum = 0;
      ids.forEach(function (sid) {
        var g = S.quiz[qk(sid, q.id)];
        if (g && g.best != null) { graded++; sum += g.best; }
        else miss++;
      });
      var sub = ids.length ? (graded + '/' + ids.length + ' submitted · ' + miss + ' missing' + (graded ? ' · avg best ' + Math.round(sum / graded) + '%' : '')) : 'No students';
      return itemCard({ icon: 'fa-list-check', title: q.title || 'Quiz', sub: sub, kind: 'quiz', id: q.id, cta: 'Open grades' });
    }).join('') || '<li class="status-note">No quizzes posted to this class yet.</li>';
    return;
  }
  if (listW) listW.hidden = true;
  if (detW) detW.hidden = false;
  el('quizBackLabel').textContent = 'Back to quizzes';
  var ids2 = visIds();
  var graded2 = 0, miss2 = 0, sum2 = 0;
  ids2.forEach(function (sid) {
    var g2 = S.quiz[qk(sid, quiz.id)];
    if (g2 && g2.best != null) { graded2++; sum2 += g2.best; }
    else miss2++;
  });
  el('quizDetailMeta').textContent = (quiz.title || 'Quiz') + ' · ' + graded2 + '/' + ids2.length + ' submitted · ' + miss2 + ' missing' + (graded2 ? ' · avg best ' + Math.round(sum2 / graded2) + '%' : '');
  var body = '<tbody>' + ids2.map(function (sid) {
    var g = S.quiz[qk(sid, quiz.id)];
    var cell = (!g || g.best == null)
      ? '<span class="cell-miss">— missing</span>'
      : '<span class="cell-best ' + sc(g.best) + '">Best ' + g.best + '%</span><span class="cell-first">First ' + g.first + '%' + (g.count > 1 ? ' · ' + g.count + ' tries' : '') + '</span>';
    return '<tr><th><a href="#" data-student="' + esc(sid) + '" style="color:inherit;text-decoration:none;">' + esc(S.names[sid] || 'Student') + '</a></th><td>' + cell + '</td></tr>';
  }).join('') + '</tbody>';
  el('quizMatrix').innerHTML = '<thead><tr><th class="sticky-col">Student</th><th>' + esc(quiz.title || 'Quiz') + '</th></tr></thead>' + body;
}
function renderAll() { renderKpis(); if (S.tab === 'lessons') renderLessonView(); else renderQuizView(); }
//P5
function xlsCell(v, style) {
  var s = String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<td' + (style ? ' style="' + style + '"' : '') + '>' + s + '</td>';
}
function xlsHead(v) {
  var s = String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return '<th style="background:#2563eb;color:#ffffff;font-weight:bold;padding:6px 10px;border:1px solid #1e40af;">' + s + '</th>';
}
function dlXls(name, title, headers, rows, colWidths) {
  var H = 'background:#ffffff;';
  var B = 'border:1px solid #cbd5e1;padding:6px 10px;';
  var GOOD = B + 'background:#ecfdf5;color:#047857;font-weight:bold;';
  var WARN = B + 'background:#fffbeb;color:#92400e;';
  var BAD = B + 'background:#fef2f2;color:#b91c1c;font-weight:bold;';
  var PLAIN = B;
  var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">'
    + '<head><meta charset="UTF-8"></head><body>'
    + '<table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-family:Calibri,Arial;font-size:11pt;">'
    + '<tr><td colspan="' + headers.length + '" style="font-size:14pt;font-weight:bold;padding:8px 10px;">' + String(title).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</td></tr>'
    + '<tr>' + headers.map(xlsHead).join('') + '</tr>'
    + rows.map(function (r) {
        return '<tr>' + r.map(function (c) {
          var st = PLAIN;
          if (c && typeof c === 'object') { st = c.t === 'good' ? GOOD : c.t === 'warn' ? WARN : c.t === 'bad' ? BAD : PLAIN; return xlsCell(c.v, st + 'mso-number-format:\\@;'); }
          return xlsCell(c, st + 'mso-number-format:\\@;');
        }).join('') + '</tr>';
      }).join('')
    + '</table></body></html>';
  void H; void colWidths;
  var blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function () { try { URL.revokeObjectURL(a.href); a.remove(); } catch (e) {} }, 500);
}
function currentClassTitle() {
  var cls = '';
  S.classes.forEach(function (c) { if (String(c.id) === String(S.classId)) cls = c.title || ''; });
  return cls;
}
// One description of the export table, shared by the Excel and PDF renderers so
// both downloads always contain the same rows. Excel cells may be {v,t}
// objects for color; plainCell() flattens them for PDF.
function buildExportTable() {
  var ids = visIds(), stamp = new Date().toISOString().slice(0, 10);
  var cls = currentClassTitle();
  var t = { name: '', title: '', headers: [], rows: [] };
  if (S.tab === 'quizzes' && S.openQuiz) {
    var qTitle = 'Quiz';
    S.quizzes.forEach(function (q) { if (String(q.id) === String(S.openQuiz)) qTitle = q.title || 'Quiz'; });
    t.name = 'reports-quiz-' + stamp + '.xls';
    t.title = cls + ' — ' + qTitle;
    t.headers = ['Student', 'Best', 'First', 'Attempts', 'Status'];
    t.rows = ids.map(function (sid) {
      var g = S.quiz[qk(sid, S.openQuiz)];
      if (!g || g.best == null) return [S.names[sid] || 'Student', '—', '—', '0', { v: 'Missing', t: 'bad' }];
      var tg = window.AssemblyLabGrading.isPass(g.best) ? 'good' : g.best >= 40 ? 'warn' : 'bad';
      return [S.names[sid] || 'Student', { v: g.best + '%', t: tg }, g.first + '%', String(g.count), { v: 'Submitted', t: 'good' }];
    });
  } else if (S.tab === 'lessons' && S.openTopic) {
    var tp = null, k;
    for (k = 0; k < S.topics.length; k++) { if (String(S.topics[k].id) === String(S.openTopic)) tp = S.topics[k]; }
    var bites = tp ? (tp.bites || []) : [];
    if (!tp) S.standalone.forEach(function (b) { if (String(b.id) === String(S.openTopic)) bites = [b]; });
    var tTitle = tp ? (tp.title || 'Topic') : ((bites[0] && bites[0].title) || 'Lesson');
    t.name = 'reports-topic-' + stamp + '.xls';
    t.title = cls + ' — ' + tTitle;
    t.headers = ['Student'].concat(bites.map(function (b) { return b.title || 'Lesson'; }));
    t.rows = ids.map(function (sid) {
      return [S.names[sid] || 'Student'].concat(bites.map(function (b) {
        var r = S.prog[lk(sid, b.id)];
        if (!r) return { v: 'Not started', t: '' };
        var p = Number(r.progress_percent || 0);
        return { v: p + '%' + (r.completed ? ' ✓' : ''), t: r.completed ? 'good' : p > 0 ? 'warn' : '' };
      }));
    });
  } else if (S.tab === 'quizzes') {
    t.name = 'reports-quizzes-' + stamp + '.xls';
    t.title = cls + ' — Quizzes';
    t.headers = ['Quiz', 'Submitted', 'Missing quizzes', 'Avg best'];
    t.rows = S.quizzes.map(function (q) {
      var gd = 0, ms = 0, sm = 0;
      ids.forEach(function (sid) {
        var g2 = S.quiz[qk(sid, q.id)];
        if (g2 && g2.best != null) { gd++; sm += g2.best; } else ms++;
      });
      return [q.title || 'Quiz', String(gd), ms ? { v: String(ms), t: 'bad' } : '0', gd ? Math.round(sm / gd) + '%' : '—'];
    });
  } else {
    t.name = 'reports-topics-' + stamp + '.xls';
    t.title = cls + ' — Lessons';
    t.headers = ['Topic', 'Bites', 'Finished', 'Started'];
    t.rows = S.topics.map(function (topic) {
      var fin = 0, st = 0;
      ids.forEach(function (sid) {
        var started = false, all = (topic.bites || []).length > 0;
        (topic.bites || []).forEach(function (b) {
          var r = S.prog[lk(sid, b.id)];
          if (r) started = true; else all = false;
          if (r && !r.completed) all = false;
        });
        if (started) st++;
        if (all && (topic.bites || []).length) fin++;
      });
      return [topic.title || 'Topic', String((topic.bites || []).length), fin + ' / ' + ids.length, st + ' / ' + ids.length];
    });
  }
  return t;
}
function exportCsv() {
  var t = buildExportTable();
  dlXls(t.name, t.title, t.headers, t.rows);
}
function plainCell(c) {
  return String(c && typeof c === 'object' ? (c.v == null ? '' : c.v) : (c == null ? '' : c));
}
function exportPdf() {
  var JsPDF = window.jspdf && window.jspdf.jsPDF;
  if (!JsPDF) { fb('PDF export is unavailable. Check your connection and reload.', true); return; }
  var t = buildExportTable();
  var brand = [37, 99, 235], accent = [96, 165, 250], ink = [15, 23, 42], muted = [100, 116, 139];
  var doc = new JsPDF({ unit: 'pt', format: 'a4' });
  var pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight(), m = 40;
  var setFill = function (c) { doc.setFillColor(c[0], c[1], c[2]); };
  var setInk = function (c) { doc.setTextColor(c[0], c[1], c[2]); };
  var classTitle = currentClassTitle() || 'Class';
  var generated = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());

  // Cover band
  setFill(brand); doc.rect(0, 0, pw, 88, 'F');
  setFill(accent); doc.rect(0, 84, pw, 4, 'F');
  setInk([255, 255, 255]);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.text('AssemblyLab', m, 36);
  doc.setFontSize(13); doc.text(t.title, m, 58);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text('Class report · ' + classTitle + ' · Generated ' + generated, m, 75);

  doc.autoTable({
    startY: 112,
    head: [t.headers],
    body: t.rows.map(function (r) { return r.map(plainCell); }),
    margin: { left: m, right: m, top: 60, bottom: 46 },
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 6, textColor: ink, lineColor: [226, 232, 240], lineWidth: 0.5, overflow: 'linebreak' },
    headStyles: { fillColor: brand, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    alternateRowStyles: { fillColor: [244, 247, 251] },
    didDrawPage: function () {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); setInk(muted);
      doc.text('AssemblyLab · ' + classTitle + ' · Page ' + doc.internal.getCurrentPageInfo().pageNumber, m, ph - 24);
      doc.text('Confidential — classroom use only', pw - m, ph - 24, { align: 'right' });
    }
  });
  doc.save(t.name.replace(/\.xls$/, '.pdf'));
}
function openDrawer(sid) {
  el('drawerName').textContent = S.names[sid] || 'Student';
  var cls = '';
  S.classes.forEach(function (c) { if (String(c.id) === String(S.classId)) cls = c.title || ''; });
  el('drawerMeta').textContent = cls || 'Class';
  el('drawerLessons').innerHTML = S.topics.map(function (t) {
    var a = (function () {
      var sum = 0, n = 0, done = 0;
      (t.bites || []).forEach(function (b) {
        var r = S.prog[lk(sid, b.id)];
        if (!r) return;
        sum += Number(r.progress_percent || 0); n++;
        if (r.completed) done++;
      });
      return n ? (done + '/' + (t.bites || []).length + ' done · ' + Math.round(sum / n) + '%') : 'Not started';
    })();
    var aid = S.assignByTopic[t.id];
    var link = aid ? ' <a href="class-activity.html?classId=' + encodeURIComponent(S.classId) + '&assignId=' + encodeURIComponent(aid) + '">Open</a>' : '';
    return '<div class="drawer-row"><span>' + esc(t.title || 'Topic') + '</span><span>' + esc(a) + link + '</span></div>';
  }).join('') || '<p class="status-note">No topics posted.</p>';
  el('drawerQuizzes').innerHTML = S.quizzes.map(function (q) {
    var g = S.quiz[qk(sid, q.id)];
    var qa = S.assignByQuiz[q.id];
    var ql = qa ? ' <a href="class-activity.html?classId=' + encodeURIComponent(S.classId) + '&assignId=' + encodeURIComponent(qa) + '">Open</a>' : '';
    return '<div class="drawer-row"><span>' + esc(q.title || 'Quiz') + '</span><span>' + (g && g.best != null ? esc('Best ' + g.best + '% / First ' + g.first + '%') : 'Missing') + ql + '</span></div>';
  }).join('') || '<p class="status-note">No quizzes posted.</p>';
  var d = el('studentDrawer');
  d.hidden = false; d.classList.add('open');
}
function closeDrawer() { var d = el('studentDrawer'); d.classList.remove('open'); d.hidden = true; }
//P6
async function loadClass() {
  fb('');
  var roster = await window.AssemblyLabSections.classRoster(S.classId);
  S.roster = roster; S.names = {};
  (roster.profiles || []).forEach(function (p) {
    var nm = (((p.firstname || '') + ' ' + (p.lastname || '')).trim() || p.email || 'Student');
    S.names[p.id] = nm;
  });
  var ids = (roster.profiles || []).map(function (p) { return p.id; });
  S.topics = []; S.standalone = []; S.quizzes = []; S.prog = {}; S.quiz = {};
  S.assignByQuiz = {}; S.assignByTopic = {}; S.openTopic = ''; S.openQuiz = '';
  if (!ids.length) { renderAll(); return; }
  var la = await window.supabase.from('lesson_assignments').select('id,lesson_id,series_id').eq('class_id', S.classId).limit(200);
  var qa = await window.supabase.from('quiz_assignments').select('id,quiz_id').eq('class_id', S.classId).limit(200);
  if (la.error) throw la.error;
  if (qa.error) throw qa.error;
  var seriesIds = [], soloIds = [], quizIds = [];
  (la.data || []).forEach(function (a) {
    if (a.series_id) {
      if (seriesIds.indexOf(a.series_id) === -1) seriesIds.push(a.series_id);
      S.assignByTopic[a.series_id] = S.assignByTopic[a.series_id] || a.id;
    } else if (a.lesson_id) {
      if (soloIds.indexOf(a.lesson_id) === -1) soloIds.push(a.lesson_id);
    }
  });
  (qa.data || []).forEach(function (a) {
    if (a.quiz_id && quizIds.indexOf(a.quiz_id) === -1) quizIds.push(a.quiz_id);
    if (a.quiz_id && !S.assignByQuiz[a.quiz_id]) S.assignByQuiz[a.quiz_id] = a.id;
  });
  var seriesRows = [];
  if (seriesIds.length) {
    var sr = await window.supabase.from('lesson_series').select('id,title').in('id', seriesIds);
    if (!sr.error) seriesRows = sr.data || [];
  }
  var topics = [];
  for (var i = 0; i < seriesRows.length; i++) {
    var bites = [];
    try { bites = await window.AssemblyLabSeries.seriesLessons(seriesRows[i].id, false); } catch (e) { bites = []; }
    topics.push({ id: seriesRows[i].id, title: seriesRows[i].title, bites: bites || [] });
  }
  S.topics = topics;
  var soloRows = [];
  if (soloIds.length) {
    var lr = await window.supabase.from('lessons').select('id,title').in('id', soloIds).limit(200);
    if (!lr.error) soloRows = lr.data || [];
  }
  S.standalone = soloRows;
  var qRows = [];
  if (quizIds.length) {
    var qr = await window.supabase.from('quizzes').select('id,title').in('id', quizIds).limit(200);
    if (!qr.error) qRows = qr.data || [];
  }
  S.quizzes = qRows;
  var biteIds = [];
  topics.forEach(function (t) { (t.bites || []).forEach(function (b) { if (biteIds.indexOf(b.id) === -1) biteIds.push(b.id); }); });
  soloIds.forEach(function (id) { if (biteIds.indexOf(id) === -1) biteIds.push(id); });
  if (ids.length && biteIds.length) {
    var pr = await window.supabase.from('lesson_progress').select('student_id,lesson_id,completed,progress_percent').in('student_id', ids).in('lesson_id', biteIds).limit(1500);
    if (pr.error) throw pr.error;
    (pr.data || []).forEach(function (r) { S.prog[lk(r.student_id, r.lesson_id)] = r; });
  }
  if (ids.length && quizIds.length) {
    var a1 = await window.supabase.from('quiz_attempts').select('user_id,quiz_id,quizId,percent,score,earnedPoints,totalPoints,submittedAt,startedAt').in('user_id', ids).limit(1500);
    var a2 = await window.supabase.from('quiz_attempts').select('userId,quiz_id,quizId,percent,score,earnedPoints,totalPoints,submittedAt,startedAt').in('userId', ids).limit(1500);
    if (a1.error) throw a1.error;
    if (a2.error) throw a2.error;
    var byPair = {};
    var pushA = function (sid, qid, a) {
      if (!qid || quizIds.indexOf(qid) === -1) return;
      var p = pctOf(a);
      if (p == null) return;
      var k = qk(sid, qid);
      byPair[k] = byPair[k] || [];
      byPair[k].push({ p: p, at: Date.parse(a.submittedAt || a.startedAt || '') || 0 });
    };
    (a1.data || []).forEach(function (a) { pushA(a.user_id, a.quiz_id || a.quizId, a); });
    (a2.data || []).forEach(function (a) { pushA(a.userId, a.quiz_id || a.quizId, a); });
    Object.keys(byPair).forEach(function (k) {
      var arr = byPair[k].sort(function (x, y) { return x.at - y.at; });
      S.quiz[k] = { best: Math.max.apply(null, arr.map(function (x) { return x.p; })), first: arr[0].p, count: arr.length };
    });
  }
  renderAll();
}
//P7
async function init() {
  try {
    if (!window.supabase) { fb('Could not connect. Reload.', true); return; }
    var sess = await window.supabase.auth.getSession();
    if (!sess.data.session || !sess.data.session.user) { window.location.href = 'login.html'; return; }
    S.user = sess.data.session.user;
    var prof = await window.supabase.from('user_profiles').select('role').eq('id', S.user.id).maybeSingle();
    var role = String((prof.data && prof.data.role) || '').toLowerCase();
    if (role !== 'teacher' && role !== 'professor') { window.location.href = 'student-home.html'; return; }
    var params = new URLSearchParams(window.location.search);
    var urlClass = (params.get('classId') || '').trim();
    var all = await window.AssemblyLabSections.myClasses(S.user.id);
    var mine = (all || []).filter(function (c) { return String(c.professor_id || '') === String(S.user.id); });
    S.classes = (mine.length ? mine : (all || []));
    var sel = el('classSelect');
    sel.innerHTML = S.classes.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.title || 'Class') + '</option>';
    }).join('') || '<option value="">No classes</option>';
    var last = '';
    try { last = sessionStorage.getItem('reports:classId') || ''; } catch (e) {}
    var has = function (id) { return S.classes.some(function (c) { return String(c.id) === String(id); }); };
    S.classId = (urlClass && has(urlClass)) ? urlClass : (last && has(last) ? last : ((S.classes[0] || {}).id || ''));
    if (!S.classId) { fb('Create a class in Sections first, then open Reports.', true); return; }
    sel.value = S.classId;
    try { sessionStorage.setItem('reports:classId', S.classId); } catch (e) {}
    sel.addEventListener('change', async function () {
      S.classId = sel.value;
      try { sessionStorage.setItem('reports:classId', S.classId); } catch (e) {}
      var u = new URL(window.location.href); u.searchParams.set('classId', S.classId);
      window.history.replaceState({}, '', u.toString());
      try { await loadClass(); } catch (e) { console.error(e); fb('Unable to load this class. Run migration 031 then reload.', true); }
    });
    el('reportSearch').addEventListener('input', function () { S.search = el('reportSearch').value || ''; renderAll(); });
    el('tabBtnLessons').addEventListener('click', function () { setTab('lessons'); });
    el('tabBtnQuizzes').addEventListener('click', function () { setTab('quizzes'); });
    el('exportCsvBtn').addEventListener('click', exportCsv);
    el('exportPdfBtn').addEventListener('click', exportPdf);
    el('printBtn').addEventListener('click', function () { window.print(); });
    el('lessonBackBtn').addEventListener('click', function () { S.openTopic = ''; renderLessonView(); });
    el('quizBackBtn').addEventListener('click', function () { S.openQuiz = ''; renderQuizView(); });
    document.addEventListener('click', function (e) {
      var o = e.target && e.target.closest ? e.target.closest('a[data-open]') : null;
      if (o) {
        e.preventDefault();
        var parts = (o.getAttribute('data-open') || '').split(':');
        if (parts[0] === 'topic') { S.openTopic = parts.slice(1).join(':'); renderLessonView(); }
        if (parts[0] === 'quiz') { S.openQuiz = parts.slice(1).join(':'); renderQuizView(); }
        return;
      }
      var st = e.target && e.target.closest ? e.target.closest('a[data-student]') : null;
      if (st) { e.preventDefault(); openDrawer(st.getAttribute('data-student')); }
    });
    el('drawerClose').addEventListener('click', closeDrawer);
    el('drawerScrim').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
    setTab('lessons');
    await loadClass();
  } catch (e) {
    console.error(e);
    fb('Unable to load reports. If rows are empty, apply scripts/migrations/031_teacher_reports.sql, then reload.', true);
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
})();






