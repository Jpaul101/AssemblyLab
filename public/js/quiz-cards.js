// Shared quiz-card rendering helpers — the single source of truth used by
// both studentQuiz.html (recent-activity grid) and quizzes.html (all-quizzes
// page) so the two cards can never drift apart. Pure builders only: no DOM
// access at load time, no initialization, safe to include anywhere.
(function () {
  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // A display name that is not itself an email address ('' when it looks like one).
  function cleanName(value) {
    var s = String(value == null ? '' : value).trim();
    return (s && s.indexOf('@') === -1) ? s : '';
  }

  // "juan.delacruz@example.com" -> "Juan Delacruz".
  function nameFromEmail(value) {
    var email = String(value == null ? '' : value).trim();
    var at = email.indexOf('@');
    if (at <= 0) return '';
    return email.slice(0, at).replace(/[._-]+/g, ' ').split(/\s+/).filter(Boolean).map(function (part) {
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    }).join(' ');
  }

  // The score a card should show for one quiz, from that student's attempt
  // rows. It is the newest attempt that actually carries a score, not simply
  // the newest row: a run can leave a scoreless row beside its scored row (the
  // live-session row is only closed lazily, so it often ends up with the later
  // finished_at), and taking the newest row outright labelled a quiz the
  // student had finished and been graded on as ungraded.
  // `timeOf(attempt)` returns that attempt's completion time in ms (0 when
  // unknown). Returns a rounded 0-100 percent, or null when no attempt for
  // `quizId` has a recorded score.
  function accuracyFrom(attempts, quizId, timeOf) {
    var id = String(quizId == null ? '' : quizId);
    var best = null;
    var bestMs = -1;
    for (var i = 0; i < (attempts || []).length; i++) {
      var attempt = attempts[i];
      if (!attempt || String(attempt.quizId || attempt.quiz_id || '') !== id) continue;
      var p = attempt.percent;
      if (typeof p !== 'number' || !isFinite(p)) continue;
      var ms = Number(timeOf ? timeOf(attempt) : 0) || 0;
      if (best == null || ms >= bestMs) { best = p; bestMs = ms; }
    }
    if (best == null) return null;
    return Math.max(0, Math.min(100, Math.round(best)));
  }

  // Accuracy bar. `attempted` matters: an attempt can exist with no recorded
  // score (a quiz with nothing auto-gradable, or a row written before grading
  // became fully automatic). Those must not read "Not attempted yet", which
  // would contradict the Completed tab they appear in — and they must not read
  // "Awaiting score" either, because grading is automatic and no human is
  // going to score them.
  function accuracyBar(acc, attempted) {
    if (acc != null) {
      var cls = window.AssemblyLabGrading.isPass(acc) ? 'acc-high' : (acc >= 50 ? 'acc-mid' : 'acc-low');
      return '<div class="acc-bar ' + cls + '"><span style="width:' + acc + '%"></span><b>' + acc + '% accuracy</b></div>';
    }
    if (attempted) {
      return '<div class="acc-bar acc-none"><span>Not scored</span></div>';
    }
    return '<div class="acc-bar acc-none"><span>Not attempted yet</span></div>';
  }

  // A quiz whose deadline has passed with no attempt. It can no longer be
  // taken, so state that plainly instead of showing accuracy for an attempt
  // that cannot happen. The student-facing name for this state is "Missing",
  // matching the tab it files under.
  function endedBar(label) {
    var when = String(label == null ? '' : label).trim();
    return '<div class="acc-bar acc-closed"><span>' + escapeHtml(when ? 'Missing · ' + when : 'Missing') + '</span></div>';
  }

  // The cover tag for a quiz the deadline closed without an attempt. Separate
  // from the bar caption so the state is legible at a glance from the artwork,
  // the same way the resume card marks "In progress".
  function missedPill() {
    return '<span class="status-pill is-missed">Missing</span>';
  }

  // One quiz card. q: {id,title,questions,author,sections}; acc: number|null.
  // q.sections (optional): class names this quiz was posted to — rendered as
  // small origin chips under the author line so students can tell which
  // section a quiz came from. Loader responsibility, not the card's.
  // opts.ended marks a closed quiz: it is not openable, so it carries no
  // data-start-href and bindCards leaves it inert.
  // Cover is hashed from the quiz id (not the row index) so re-sorting the
  // row never reshuffles artwork; i is only the entrance-stagger order.
  function card(q, i, acc, opts) {
    var ended = !!(opts && opts.ended);
    var hid = 0;
    var hs = String(q && q.id == null ? '' : q.id);
    for (var hi = 0; hi < hs.length; hi++) { hid = ((hid << 5) - hid + hs.charCodeAt(hi)) | 0; }
    var cover = 'cover-' + (Math.abs(hid) % 4);
    var qsLabel = q.questions === 1 ? '1 Q' : q.questions + ' Qs';
    // Open by quiz id. Codes are no longer part of the flow: a quiz reaches a
    // student through their section, and student-quiz.js already accepts
    // ?quiz=<id>, so the card must not depend on a share code to be openable.
    var startHref = (!ended && q.id) ? 'quiz-take.html?quiz=' + encodeURIComponent(q.id) : '';
    var endedLabel = String((opts && opts.endedLabel) || '').trim();
    // The cover is aria-hidden, so the tag is stated here for screen readers.
    // Wording matches the visible capsule so both read the same.
    var endedAria = ended
      ? ' aria-label="' + escapeHtml(q.title) + ' — missing' + (endedLabel ? ', deadline ' + escapeHtml(endedLabel) : '') + '"'
      : '';
    return ''
      + '<article class="quiz-card' + (ended ? ' is-ended' : '') + '" data-id="' + escapeHtml(q.id) + '"'
      + (startHref ? ' data-start-href="' + escapeHtml(startHref) + '" tabindex="0" role="button" aria-label="Start ' + escapeHtml(q.title) + '"' : ' aria-disabled="true"' + endedAria)
      + ' style="--d:' + Math.min(i * 50, 320) + 'ms">'
      + '<div class="quiz-cover ' + cover + '" aria-hidden="true"><i class="fa-solid fa-clipboard-list"></i><span class="cover-qs">' + qsLabel + '</span>'
      + (ended ? missedPill() : '')
      + '</div>'
      + '<div class="quiz-body">'
      + '<h3>' + escapeHtml(q.title) + '</h3>'
      + (q.author ? '<p class="quiz-author">By ' + escapeHtml(q.author) + '</p>' : '')
      + (q.sections && q.sections.length ? '<p class="quiz-origin">' + q.sections.slice(0, 3).map(function (s) { return '<span class="origin-chip">' + escapeHtml(s) + '</span>'; }).join('') + (q.sections.length > 3 ? '<span class="origin-chip origin-more">+' + (q.sections.length - 3) + '</span>' : '') + '</p>' : '')
      + (ended ? endedBar(endedLabel) : accuracyBar(acc, !!(opts && opts.attempted)))
      + (startHref ? '' : (ended ? '' : '<p class="quiz-nocode">This quiz is not available right now</p>'))
      + '</div>'
      + '</article>';
  }

  // Wire click + Enter/Space activation onto rendered cards.
  function bindCards(scope) {
    (scope || document).querySelectorAll('.quiz-card[data-start-href]').forEach(function (el) {
      var go = function () {
        var href = el.getAttribute('data-start-href');
        if (href) window.location.href = href;
      };
      el.addEventListener('click', go);
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
      });
    });
  }

  window.QuizCards = {
    escapeHtml: escapeHtml,
    cleanName: cleanName,
    nameFromEmail: nameFromEmail,
    accuracyFrom: accuracyFrom,
    accuracyBar: accuracyBar,
    card: card,
    bindCards: bindCards
  };
})();
