(function () {
  const state = {
    user: null,
    userData: null,
    currentQuiz: null,
    currentQuestionIndex: 0,
    answers: {},
    startedAtMs: 0,
    submitting: false,
    pastAttemptsRefreshTimer: null,
    refreshingPastAttempts: false,
    lastJoinPopupKey: "",
    joinLoading: false
  };

  // Teacher "Preview as student" (?preview=teacher): same take UI, no class
  // join, no persistence. Drafts open, gates are bypassed, submit is local-only.
  function isTeacherPreview() {
    try {
      return new URLSearchParams(window.location.search).get("preview") === "teacher";
    } catch (e) { return false; }
  }
  function showTeacherPreviewBanner() {
    try {
      var banner = document.getElementById("teacherPreviewBanner");
      if (!banner) return;
      banner.classList.remove("hidden");
      var exit = document.getElementById("teacherPreviewExitBtn");
      if (exit && !exit.dataset.bound) {
        exit.dataset.bound = "1";
        exit.addEventListener("click", function () {
          window.location.href = "teacherQuiz.html";
        });
      }
    } catch (e) {}
  }

  // Uniform 60s SWR .  same as lesson/class hubs
  const QUIZ_CACHE_KEY = "al_student_quiz_cache_v1";
  const QUIZ_CACHE_TTL = 60000;
  function quizSaveCache(payload) {
    try { localStorage.setItem(QUIZ_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: payload })); } catch (e) {}
  }
  function quizRestoreCache() {
    try {
      const raw = localStorage.getItem(QUIZ_CACHE_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.ts || Date.now() - p.ts > QUIZ_CACHE_TTL) return null;
      return p.data;
    } catch (e) { return null; }
  }
  function quizInjectSkeleton() {
    const boxes = [elements.pastResultsList, elements.questionNavigator].filter(Boolean);
    boxes.forEach(box => {
      if (!box.innerHTML.trim()) {
        box.innerHTML = '<div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div>'.repeat(2);
      }
    });
  }

  const elements = {
    loadingState: document.getElementById("loadingState"),
    errorState: document.getElementById("errorState"),
    errorMessage: document.getElementById("errorMessage"),
    retryLoadBtn: document.getElementById("retryLoadBtn"),
    emptyState: document.getElementById("emptyState"),
    joinState: document.getElementById("joinState"),
    quizWorkspace: document.getElementById("quizWorkspace"),
    pastResultsSection: document.getElementById("pastResultsSection"),
    pastResultsList: document.getElementById("pastResultsList"),
    pastResultsCount: document.getElementById("pastResultsCount"),
    quizMetaBar: document.getElementById("quizMetaBar"),
    quizTitle: document.getElementById("quizTitle"),
    quizSubtitle: document.getElementById("quizSubtitle"),
    currentQuestion: document.getElementById("currentQuestion"),
    totalQuestions: document.getElementById("totalQuestions"),
    progressText: document.getElementById("progressText"),
    progressBar: document.getElementById("progressBar"),
    leaveQuizBtn: document.getElementById("leaveQuizBtn"),
    joinWithCodeBtn: document.getElementById("joinWithCodeBtn"),
    joinWithLinkBtn: document.getElementById("joinWithLinkBtn"),
    quizLinkInput: document.getElementById("quizLinkInput"),
    joinFeedback: document.getElementById("joinFeedback"),
    questionNavigator: document.getElementById("questionNavigator"),
    questionNumberBadge: document.getElementById("questionNumberBadge"),
    questionType: document.getElementById("questionType"),
    questionPoints: document.getElementById("questionPoints"),
    questionPrompt: document.getElementById("questionPrompt"),
    questionCodeBlock: document.getElementById("questionCodeBlock"),
    choiceOptions: document.getElementById("choiceOptions"),
    shortAnswerWrap: document.getElementById("shortAnswerWrap"),
    shortAnswerInput: document.getElementById("shortAnswerInput"),
    prevBtn: document.getElementById("prevBtn"),
    nextBtn: document.getElementById("nextBtn"),
    autoSaveIndicator: document.getElementById("autosaveIndicator"),
    submitCard: document.getElementById("submitCard"),
    submitSummary: document.getElementById("submitSummary"),
    submitBtn: document.getElementById("submitBtn"),
    studentNameChip: document.getElementById("studentNameChip"),
    studentAvatar: document.getElementById("studentAvatar")
  };

  var autoSaveTimeout = null;

  // Floating Next FAB removed; positioning function deleted.

  function setElementText(el, value) {
    if (!el) {
      return;
    }
    el.textContent = value;
  }

  function setAvatarElement(el, displayName, avatarUrl) {
    if (!el) {
      return;
    }

    if (el.tagName === "IMG") {
      if (avatarUrl) {
        el.src = avatarUrl;
        el.alt = displayName + " avatar";
        el.removeAttribute("data-has-photo");
      } else {
        el.removeAttribute("src");
        el.alt = displayName;
        el.setAttribute("data-has-photo", "false");
      }
      return;
    }

    // Unified empty state: sidebar-style user-icon placeholder, never initials.
    if (avatarUrl) {
      el.style.backgroundImage = "url('" + avatarUrl + "')";
      el.style.backgroundSize = "cover";
      el.style.backgroundPosition = "center";
      el.textContent = "";
      el.setAttribute("data-has-photo", "true");
    } else {
      el.style.backgroundImage = "none";
      el.setAttribute("data-has-photo", "false");
      el.innerHTML = '<i class="fa-solid fa-user" aria-hidden="true"></i>';
    }
  }

  function setView(mode) {
    if (elements.loadingState) elements.loadingState.classList.toggle("hidden", mode !== "loading");
    if (elements.errorState) elements.errorState.classList.toggle("hidden", mode !== "error");
    if (elements.emptyState) elements.emptyState.classList.toggle("hidden", mode !== "empty");
    if (elements.joinState) elements.joinState.classList.toggle("hidden", mode !== "join");
    if (elements.quizWorkspace) elements.quizWorkspace.classList.toggle("hidden", mode !== "quiz");
    if (elements.quizMetaBar) elements.quizMetaBar.classList.toggle("hidden", mode !== "quiz");

    if (elements.pastResultsSection) {
      elements.pastResultsSection.classList.toggle("hidden", mode === "quiz");
    }

    // If a global LoadingOverlay is provided, toggle it too for a standard experience
    try {
      if (window.LoadingOverlay && typeof window.LoadingOverlay.show === 'function') {
        if (mode === 'loading') {
          window.LoadingOverlay.show();
        } else {
          window.LoadingOverlay.hide();
        }
      }
    } catch (e) {
      // ignore
    }
  }

  function showJoinFeedback(message, tone) {
    setElementText(elements.joinFeedback, message || "");
    if (elements.joinFeedback) {
      elements.joinFeedback.classList.remove("text-rose-600", "text-emerald-600", "text-slate-500");
      if (tone === "error") {
        elements.joinFeedback.classList.add("text-rose-600");
      } else if (tone === "success") {
        elements.joinFeedback.classList.add("text-emerald-600");
      } else {
        elements.joinFeedback.classList.add("text-slate-500");
      }
    }

    // Always show a modal for join errors so the reason is impossible to miss.
    if (tone === "error" && message) {
      const popupKey = String(message).trim();
      if (popupKey) {
        state.lastJoinPopupKey = popupKey;
        showJoinErrorModal(popupKey);
      }
    }
  }

  function notifyJoinFailure(message) {
    const reason = String(message || "Unable to join this quiz right now.").trim() || "Unable to join this quiz right now.";
    showJoinFeedback(reason, "error");
    // Force modal call as a fail-safe even if feedback rendering changes.
    showJoinErrorModal(reason);
    // The take page has nothing left to show for a quiz it cannot open: stop
    // the spinner, cancel the load watchdog, and arm the exit path so the
    // student is returned to the hub once they dismiss the reason rather than
    // being parked on a dead quiz view waiting for a load that never comes.
    if (window.__QUIZ_TAKE_MODE) {
      const loadingScreen = document.getElementById("takeLoadingScreen");
      if (loadingScreen) loadingScreen.classList.add("hidden");
      if (window.__QUIZ_TAKE_WATCHDOG) {
        clearTimeout(window.__QUIZ_TAKE_WATCHDOG);
        window.__QUIZ_TAKE_WATCHDOG = null;
      }
      window.__QUIZ_TAKE_EXIT_TO = "studentQuiz.html";
    }
  }

  // Public alias used by the take page when a Start click is blocked. Unlike
  // notifyJoinFailure this must NOT arm the hub exit: a Start denial happens
  // on an already-loaded page, so the student stays on the briefing screen with
  // the Start button intact and can retry once a retake is granted.
  function joinFailed(reasonText) {
    var reason = String(reasonText || "You cannot start this quiz right now.");
    showJoinErrorModal(reason, { keepOnPage: true });
  }

  function ensureJoinLoadingOverlay() {
    let overlay = document.getElementById("joinLoadingOverlay");
    if (overlay) {
      return overlay;
    }

    if (!document.getElementById("joinLoadingOverlayStyles")) {
      const style = document.createElement("style");
      style.id = "joinLoadingOverlayStyles";
      style.textContent = ""
        + ".join-loading-overlay { position: fixed; inset: 0; z-index: 11800; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15, 23, 42, 0.45); }"
        + ".join-loading-overlay.hidden { display: none !important; }"
        + ".join-loading-card { min-width: 220px; max-width: 92vw; border-radius: 14px; border: 1px solid #cbd5e1; background: #ffffff; color: #0f172a; box-shadow: 0 18px 40px rgba(15, 23, 42, 0.22); padding: 14px 16px; display: flex; align-items: center; gap: 10px; }"
        + ".join-loading-spinner { width: 18px; height: 18px; border-radius: 999px; border: 2px solid #cbd5e1; border-top-color: #4f46e5; animation: join-spin 0.8s linear infinite; flex: 0 0 auto; }"
        + ".join-loading-text { font-size: 13px; font-weight: 700; color: #334155; }"
        + "@keyframes join-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }";
      document.head.appendChild(style);
    }

    overlay = document.createElement("div");
    overlay.id = "joinLoadingOverlay";
    overlay.className = "join-loading-overlay hidden";
    overlay.innerHTML = ""
      + "<div class='join-loading-card' role='status' aria-live='polite'>"
      + "<span class='join-loading-spinner' aria-hidden='true'></span>"
      + "<span id='joinLoadingText' class='join-loading-text'>Joining quiz…</span>"
      + "</div>";

    document.body.appendChild(overlay);
    return overlay;
  }

  function setJoinLoading(isLoading, label) {
    // quiz-take.html has its own dedicated loading UI; suppress join overlay there.
    if (window.__QUIZ_TAKE_MODE) {
      state.joinLoading = false;
      const existing = document.getElementById("joinLoadingOverlay");
      if (existing) {
        existing.classList.add("hidden");
        existing.style.display = "none";
      }
      return;
    }

    const overlay = ensureJoinLoadingOverlay();
    if (!overlay) {
      return;
    }

    state.joinLoading = !!isLoading;
    const textEl = overlay.querySelector("#joinLoadingText");
    if (textEl && label) {
      textEl.textContent = String(label);
    }

    if (state.joinLoading) {
      overlay.classList.remove("hidden");
      if (elements.joinWithCodeBtn) elements.joinWithCodeBtn.disabled = true;
      if (elements.joinWithLinkBtn) elements.joinWithLinkBtn.disabled = true;
    } else {
      overlay.classList.add("hidden");
      if (elements.joinWithCodeBtn) elements.joinWithCodeBtn.disabled = false;
      if (elements.joinWithLinkBtn) elements.joinWithLinkBtn.disabled = false;
    }
  }

  function ensureJoinErrorModal() {
    let modal = document.getElementById("joinErrorModal");
    if (modal) {
      // Start-click denials stay on the briefing screen: clear any stale
      // hub-exit target so dismissing only closes the modal (?quiz= intact).
      if (modal._keepOnPage) {
        try { window.__QUIZ_TAKE_EXIT_TO = ""; } catch (e) {}
      } else if (window.__QUIZ_TAKE_MODE && !window.__QUIZ_TAKE_EXIT_TO) {
        try { window.__QUIZ_TAKE_EXIT_TO = "studentQuiz.html"; } catch (e) {}
      }
      return modal;
    }

    if (!document.getElementById("joinErrorModalStyles")) {
      const style = document.createElement("style");
      style.id = "joinErrorModalStyles";
      style.textContent = ""
        + ".join-error-modal-overlay { position: fixed; inset: 0; z-index: 13000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15, 23, 42, 0.56); }"
        + ".join-error-modal-overlay.hidden { display: none !important; }"
        + ".join-error-modal-card { width: min(460px, 100%); border-radius: 16px; border: 1px solid #fecaca; background: #ffffff; box-shadow: 0 20px 45px rgba(15, 23, 42, 0.24); overflow: hidden; }"
        + ".join-error-modal-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; background: #fff1f2; border-bottom: 1px solid #fecdd3; }"
        + ".join-error-modal-icon { width: 26px; height: 26px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-weight: 900; color: #ffffff; background: #e11d48; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; }"
        + ".join-error-modal-title { margin: 0; color: #9f1239; font-size: 15px; font-weight: 800; line-height: 1.2; }"
        + ".join-error-modal-body { padding: 14px 16px; color: #334155; font-size: 14px; line-height: 1.45; }"
        + ".join-error-modal-actions { display: flex; justify-content: flex-end; padding: 0 16px 14px; }"
        + ".join-error-modal-btn { border: 1px solid #e11d48; background: #e11d48; color: #ffffff; border-radius: 10px; padding: 8px 14px; font-size: 13px; font-weight: 700; cursor: pointer; }"
        + ".join-error-modal-btn:hover { background: #be123c; border-color: #be123c; }";
      document.head.appendChild(style);
    }

    modal = document.createElement("div");
    modal.id = "joinErrorModal";
    modal.className = "join-error-modal-overlay hidden";
    modal.innerHTML = ""
      + "<div class='join-error-modal-card' role='dialog' aria-modal='true' aria-labelledby='joinErrorModalTitle'>"
      + "<div class='join-error-modal-head'>"
      + "<span class='join-error-modal-icon' aria-hidden='true'>!</span>"
      + "<h3 id='joinErrorModalTitle' class='join-error-modal-title'>Joining quiz failed</h3>"
      + "</div>"
      + "<div id='joinErrorModalMessage' class='join-error-modal-body'></div>"
      + "<div class='join-error-modal-actions'>"
      + "<button id='joinErrorModalCloseBtn' class='join-error-modal-btn' type='button'>Okay</button>"
      + "</div>"
      + "</div>";

    document.body.appendChild(modal);

    // Leave the take page after a failed *load-time* join. The hub is the
    // right destination because the reason (not found, unavailable) is not
    // fixable here. Start-click denials (deadline/attempts) must NOT leave:
    // the student is parked on the briefing screen and may retry after a
    // teacher grant, so only close the modal. Safe to call when no exit is
    // armed.
    const exitTakeModeIfJoinFailed = function (opts) {
      if (!window.__QUIZ_TAKE_MODE) return;
      if (opts && opts.keepOnPage) return;
      const target = window.__QUIZ_TAKE_EXIT_TO;
      if (!target) return;
      window.__QUIZ_TAKE_EXIT_TO = "";
      window.location.href = target;
    };

    const closeModal = function () {
      modal.style.display = "none";
      modal.setAttribute("aria-hidden", "true");
      modal.classList.add("hidden");
      exitTakeModeIfJoinFailed(modal._keepOnPage ? { keepOnPage: true } : undefined);
    };

    const closeBtn = modal.querySelector("#joinErrorModalCloseBtn");
    if (closeBtn) {
      closeBtn.addEventListener("click", closeModal);
    }

    modal.addEventListener("click", function (event) {
      if (event.target === modal) {
        closeModal();
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !modal.classList.contains("hidden")) {
        closeModal();
      }
    });

    return modal;
  }

  function showJoinErrorModal(reasonText, opts) {
    const keepOnPage = !!(opts && opts.keepOnPage);
    const modal = ensureJoinErrorModal();
    modal._keepOnPage = keepOnPage;
    if (keepOnPage) {
      try { window.__QUIZ_TAKE_EXIT_TO = ""; } catch (e) {}
    } else if (window.__QUIZ_TAKE_MODE && !window.__QUIZ_TAKE_EXIT_TO) {
      try { window.__QUIZ_TAKE_EXIT_TO = "studentQuiz.html"; } catch (e) {}
    }
    if (!modal) {
      return;
    }

    const messageEl = modal.querySelector("#joinErrorModalMessage");
    if (messageEl) {
      messageEl.textContent = String(reasonText || "Unable to join this quiz right now.");
    }

    modal.classList.remove("hidden");
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");

    // Fallback: if styling conflicts keep it hidden, show native alert so reason is still visible.
    window.setTimeout(function () {
      try {
        const computed = window.getComputedStyle(modal);
        const invisible = computed.display === "none" || computed.visibility === "hidden";
        if (invisible) {
          window.alert("Joining quiz failed\n\n" + String(reasonText || "Unable to join this quiz right now."));
          exitTakeModeIfJoinFailed(opts);
        }
      } catch (error) {
        // Ignore fallback failures.
      }
    }, 30);
  }

  function formatDueLabelFromMs(valueMs) {
    if (valueMs == null || !Number.isFinite(Number(valueMs))) {
      return "No deadline";
    }

    const date = new Date(Number(valueMs));
    if (Number.isNaN(date.getTime())) {
      return "No deadline";
    }

    return date.toLocaleString([], {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function getQuizDueAtMs(quiz, source) {
    const sourceDueAtMs = source ? getTimeMs(source.dueAtMs) : null;
    if (sourceDueAtMs != null) {
      return sourceDueAtMs;
    }
    return quiz ? getTimeMs(quiz.dueAtMs) : null;
  }

  function showError(message) {
    elements.errorMessage.textContent = message || "Something went wrong while loading quiz data.";
    setView("error");

    // quiz-take.html renders its own full-screen spinner; the compat error
    // nodes above are hidden there, so surface the failure visibly instead
    // of leaving the student staring at an endless loader.
    if (window.__QUIZ_TAKE_MODE) {
      showTakeModeError(message || "Something went wrong while loading quiz data.");
    }
  }

  function showTakeModeError(message) {
    const loadingScreen = document.getElementById("takeLoadingScreen");
    const readyScreen = document.getElementById("takeReadyScreen");
    if (loadingScreen) loadingScreen.classList.add("hidden");
    if (readyScreen) readyScreen.classList.add("hidden");

    let banner = document.getElementById("takeErrorBanner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "takeErrorBanner";
      banner.style.cssText = "max-width:56rem;margin:0 auto;padding:16px;";
      banner.innerHTML = ""
        + "<div style='background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:18px 20px;color:#991b1b;'>"
        + "  <h3 style='margin:0 0 6px;font-size:16px;font-weight:800;'>Unable to load this quiz</h3>"
        + "  <p id='takeErrorBannerMessage' style='margin:0 0 14px;font-size:14px;line-height:1.5;'></p>"
        + "  <div style='display:flex;gap:10px;flex-wrap:wrap;'>"
        + "    <button id='takeErrorReloadBtn' type='button' style='padding:10px 18px;border:none;border-radius:10px;background:#dc2626;color:#fff;font-weight:700;cursor:pointer;'>Reload</button>"
        + "    <button id='takeErrorBackBtn' type='button' style='padding:10px 18px;border:1px solid #fca5a5;border-radius:10px;background:#fff;color:#991b1b;font-weight:700;cursor:pointer;'>Back to Quiz Hub</button>"
        + "  </div>"
        + "</div>";
      const main = document.querySelector("main");
      (main || document.body).insertBefore(banner, (main || document.body).firstChild);

      const reloadBtn = banner.querySelector("#takeErrorReloadBtn");
      const backBtn = banner.querySelector("#takeErrorBackBtn");
      if (reloadBtn) reloadBtn.addEventListener("click", function () { window.location.reload(); });
      if (backBtn) backBtn.addEventListener("click", function () { window.location.href = "studentQuiz.html"; });
    }

    const msgEl = banner.querySelector("#takeErrorBannerMessage");
    if (msgEl) msgEl.textContent = message;
    banner.classList.remove("hidden");
    banner.style.display = "block";
  }

  function getDisplayName(userDocData, authUser) {
    const first = (userDocData.firstname || "").trim();
    const last = (userDocData.lastname || "").trim();
    if (first || last) {
      return (first + " " + last).trim();
    }

    const displayName = (authUser.displayName || "").trim();
    if (displayName) {
      return displayName;
    }

    return ((authUser.email || "student").split("@")[0] || "Student").trim();
  }

  function updateStudentIdentity(userDocData, authUser) {
    const displayName = getDisplayName(userDocData, authUser);
    const avatarUrl = (userDocData && (userDocData.profilePhotoUrl || userDocData.profilePhotoDataUrl)) || "";

    setElementText(elements.studentNameChip, displayName);
    setAvatarElement(elements.studentAvatar, displayName, avatarUrl);
  }

  function inferQuestionType(rawQuestion) {
    const declaredType = String(rawQuestion.type || rawQuestion.questionType || "").toLowerCase();
    if (declaredType.includes("code-output") || declaredType.includes("testcase")) {
      return "code-output";
    }
    if (declaredType.includes("short") || declaredType.includes("text") || declaredType.includes("essay")) {
      return "short-answer";
    }
    if (declaredType.includes("code")) {
      return "code-snippet";
    }

    const hasOptions = Array.isArray(rawQuestion.options) || Array.isArray(rawQuestion.choices) || Array.isArray(rawQuestion.answers);
    return hasOptions ? "multiple-choice" : "short-answer";
  }

  function normalizeOptions(rawOptions) {
    if (!Array.isArray(rawOptions)) {
      return [];
    }

    return rawOptions
      .map(function (option, index) {
        if (typeof option === "string") {
          return { text: option, value: String(index) };
        }

        const text = option.text || option.label || option.value || ("Option " + (index + 1));
        return {
          text: String(text),
          value: String(option.value != null ? option.value : index),
          correct: Boolean(option.correct)
        };
      })
      .filter(function (option) {
        return option.text.trim().length > 0;
      });
  }

  function normalizeQuestion(rawQuestion, index) {
    const type = inferQuestionType(rawQuestion);
    const options = normalizeOptions(rawQuestion.options || rawQuestion.choices || rawQuestion.answers || []);
    const rawRule = rawQuestion.gradingRule || rawQuestion.rule || {};

    let correctIndex = null;
    if (Number.isInteger(rawQuestion.correctIndex)) {
      correctIndex = rawQuestion.correctIndex;
    } else {
      const optionWithFlag = options.findIndex(function (option) {
        return option.correct;
      });
      if (optionWithFlag >= 0) {
        correctIndex = optionWithFlag;
      }
    }

    const correctValue = rawQuestion.correctAnswer != null
      ? String(rawQuestion.correctAnswer)
      : rawQuestion.correct != null
        ? String(rawQuestion.correct)
        : rawQuestion.answer != null
          ? String(rawQuestion.answer)
          : "";

    const normalizedRule = {
      // A missing rule must still be auto-graded: "manual" made the question
    // ungradable and pushed the whole attempt to pending_review. Keyword
    // coverage is what the builder writes for short-answer, so it is the safe
    // default and legacy rows grade without being re-saved.
    mode: String(rawRule.mode || (type === "multiple-choice" ? "exact" : "keyword")).toLowerCase(),
      passThreshold: Math.max(0, Math.min(100, Number(rawRule.passThreshold || 70) || 70)),
      keywords: Array.isArray(rawRule.keywords)
        ? rawRule.keywords.map(function (item) { return String(item || "").trim().toLowerCase(); }).filter(Boolean)
        : []
    };

    // Code-question grading metadata. Visible cases only reach the client —
    // hidden case inputs/outputs are graded server-side (POST /api/judge) and
    // are never surfaced here.
    const gradingKind = String(rawQuestion.gradingKind || "").toLowerCase();
    const rawCases = Array.isArray(rawQuestion.cases) ? rawQuestion.cases : [];
    const visibleCases = gradingKind === "io" ? rawCases.filter(function (c) { return c.visible; }) : rawCases;

    return {
      id: String(rawQuestion.id || rawQuestion.questionId || ("q" + (index + 1))),
      type: type,
      prompt: String(rawQuestion.prompt || rawQuestion.question || rawQuestion.text || ("Question " + (index + 1))),
      points: Math.max(1, Number(rawQuestion.points || rawQuestion.weight || 1) || 1),
      options: options,
      code: String(rawQuestion.code || rawQuestion.starterCode || rawQuestion.codeSnippet || rawQuestion.snippet || ""),
      starterCode: String(rawQuestion.starterCode || rawQuestion.code || ""),
      testCases: Array.isArray(rawQuestion.testCases) ? rawQuestion.testCases : [],
      gradingKind: gradingKind || null,
      cases: gradingKind ? visibleCases.map(function (c) {
        return { id: String(c.id), input: String(c.input == null ? "" : c.input), output: String(c.output == null ? "" : c.output), visible: !!c.visible };
      }) : [],
      caseCount: gradingKind === "io" ? Math.max(visibleCases.length, rawCases.length) : (gradingKind === "completion" ? 1 : 0),
      expectedOutput: gradingKind === "completion" ? String(rawQuestion.expectedOutput || "") : "",
      sampleInput: gradingKind === "completion" ? String(rawQuestion.sampleInput || "") : "",
      correctIndex: correctIndex,
      correctValue: correctValue,
      gradingRule: normalizedRule
    };
  }

  function getTimeMs(value) {
    if (value == null) {
      return null;
    }

    if (typeof value.toMillis === "function") {
      const ms = Number(value.toMillis());
      return Number.isFinite(ms) ? ms : null;
    }

    if (typeof value.toDate === "function") {
      const date = value.toDate();
      const ms = date instanceof Date ? date.getTime() : NaN;
      return Number.isFinite(ms) ? ms : null;
    }

    if (value instanceof Date) {
      const ms = value.getTime();
      return Number.isFinite(ms) ? ms : null;
    }

    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }

    if (typeof value === "string") {
      const parsed = new Date(value);
      const ms = parsed.getTime();
      return Number.isFinite(ms) ? ms : null;
    }

    return null;
  }

  function getDueAtMsFromData(data) {
    return getTimeMs(
      data && (
        data.dueAt
        || data.publishDueAt
        || data.deadline
        || data.due_date
      )
    );
  }

  function evaluateQuizAvailability(quiz, source) {
    if (!quiz) {
      return { ok: false, reason: "Quiz not found." };
    }
    if (isTeacherPreview()) return { ok: true, reason: "" };

    const status = String(quiz.status || "").trim().toLowerCase();
    if (status && status !== "published") {
      return { ok: false, reason: "This quiz is not available yet." };
    }

    const dueAtMs = getQuizDueAtMs(quiz, source);
    if (dueAtMs != null && Date.now() >= dueAtMs) {
      return { ok: false, reason: "This quiz is no longer available because the deadline passed on " + formatDueLabelFromMs(dueAtMs) + "." };
    }

    if (!Array.isArray(quiz.questions) || !quiz.questions.length) {
      return { ok: false, reason: "Quiz has no questions yet." };
    }

    return { ok: true, reason: "" };
  }

  function normalizeQuizDocument(docId, data, source) {
    const rawQuestions = Array.isArray(data.questions)
      ? data.questions
      : Array.isArray(data.items)
        ? data.items
        : [];

    const questions = rawQuestions.map(normalizeQuestion).filter(function (question) {
      return Boolean(question.prompt);
    });

    return {
      id: docId,
      title: String(data.title || data.name || "Untitled Quiz"),
      description: String(data.description || data.subtitle || ""),
      type: String(data.type || "General"),
      status: String(data.status || "published").toLowerCase(),
      quizAuthorUid: String(data.createdBy || ""),
      quizAuthorEmail: String(data.createdByEmail || data.teacherEmail || ""),
      quizAuthorName: String(data.createdByName || data.teacherName || ""),
      dueAtMs: getDueAtMsFromData(data),
      durationMinutes: Math.max(
        1,
        Math.min(
          300,
          Number(
            data.durationMinutes
            || data.duration_minutes
            || data.timeLimitMinutes
            || data.time_limit_minutes
            || 60
          ) || 60
        )
      ),
      questions: questions,
      // 0 = unlimited, absent/!numeric = 1 (one attempt). Mirrors the
      // quiz_attempts_allowed() helper that the insert trigger enforces, so the
      // client gate and the database agree on the rule.
      attemptsAllowed: normalizeAttemptsAllowed(data.settings),
      settings: (data.settings && typeof data.settings === "object") ? data.settings : {},
      source: source || { kind: "global" }
    };
  }

  function normalizeAttemptsAllowed(settings) {
    var raw = settings && typeof settings === "object" ? settings.attemptsAllowed : null;
    var n = Number(raw);
    if (raw === null || raw === undefined || raw === "" || !isFinite(n) || n < 0) return 1;
    return Math.floor(n);
  }

  function getDraftKeyFor(uid, quizId) {
    return "studentQuizDraft_" + uid + "_" + quizId;
  }

  function getStorageKey() {
    if (!state.user || !state.currentQuiz) {
      return "studentQuizDraft";
    }
    return getDraftKeyFor(state.user.uid, state.currentQuiz.id);
  }

  function saveDraftToStorage() {
    if (isTeacherPreview()) return;
    if (!state.currentQuiz) {
      return;
    }

    const source = state.currentQuiz.source || {};
    const payload = {
      quizId: state.currentQuiz.id,
      answers: state.answers,
      startedAtMs: state.startedAtMs,
      currentQuestionIndex: state.currentQuestionIndex || 0,
      quizTitle: state.currentQuiz.title || "",
      durationMinutes: state.currentQuiz.durationMinutes || 60,
      sessionRowId: state.sessionRowId || null,
      savedAtMs: Date.now()
    };

    try {
      localStorage.setItem(getStorageKey(), JSON.stringify(payload));
    } catch (error) {
      console.warn("Unable to save quiz draft:", error);
    }
  }

  function loadDraftFromStorage() {
    if (!state.currentQuiz) {
      return false;
    }

    try {
      const raw = localStorage.getItem(getStorageKey());
      if (!raw) {
        return false;
      }

      const payload = JSON.parse(raw);
      if (!payload || payload.quizId !== state.currentQuiz.id) {
        return false;
      }

      state.answers = payload.answers || {};
      state.startedAtMs = payload.startedAtMs || Date.now();
      if (!state.sessionRowId && payload.sessionRowId) {
        state.sessionRowId = payload.sessionRowId;
      }
      // restore question index if present and valid
      if (typeof payload.currentQuestionIndex === 'number') {
        var idx = Number(payload.currentQuestionIndex) || 0;
        if (Array.isArray(state.currentQuiz.questions) && idx >= 0 && idx < state.currentQuiz.questions.length) {
          state.currentQuestionIndex = idx;
        } else {
          state.currentQuestionIndex = 0;
        }
      }
      return true;
    } catch (error) {
      console.warn("Unable to load quiz draft:", error);
      return false;
    }
  }

  function clearDraftFromStorage() {
    try {
      localStorage.removeItem(getStorageKey());
    } catch (error) {
      console.warn("Unable to clear quiz draft:", error);
    }
  }

  // ══════════════════════════════════════════════════════════════════
  // Live exam sessions: start/resume/expire across disconnects.
  //
  // Model (insert-only for students, works under stock RLS today):
  //  * starting a run INSERTs a quiz_attempts row with status
  //    "in_progress"; submitting INSERTs the final row (unchanged).
  //  * "Latest row per (user, quiz)" decides state; stale in_progress
  //    rows are ignored once a newer final row exists.
  //  * With migration 019 applied, students additionally gain an
  //    update-own policy (answer heartbeats, lazy auto-finalize) and a
  //    quiz_retakes table for teacher grants. Every privileged call is
  //    wrapped so a missing migration only degrades, never breaks.
  // ══════════════════════════════════════════════════════════════════
  var heartbeatTimeout = null;
  var heartbeatInterval = null;

  // Statuses that mean a run is over. pending_review is deliberately absent:
  // grading is automatic, so an attempt never waits on a human.
  var SESSION_FINAL = { submitted: 1 };

  // pending_review is retired: an attempt is always graded automatically, so a
  // row carrying it is a legacy finalized attempt.
  function normalizeAttemptStatus(status) {
    var s = String(status || "").trim().toLowerCase();
    return s === "pending_review" ? "submitted" : s;
  }

  function normalizeSessionRow(row) {
    if (!row) return null;
    var started = getTimeMs(row.started_at != null ? row.started_at : row.startedAt);
    return {
      id: String(row.id || ""),
      // Legacy rows written before grading became fully automatic carried
      // pending_review. Their auto score was computed at submit time, so they are
      // finalized attempts now. Mapping them here keeps the start gate from
      // treating such a row as unknown and handing out a free retake.
      status: normalizeAttemptStatus(row.status),
      startedMs: started != null ? started : 0,
      finishedMs: getTimeMs(row.finished_at != null ? row.finished_at : row.submittedAt) || 0,
      quizId: String(row.quiz_id != null ? row.quiz_id : (row.quizId || "")),
      title: String(row.quizTitle || ""),
      answers: (row.answers && typeof row.answers === "object") ? row.answers : null
    };
  }

  function sessionDurationMs(quiz) {
    return Math.max(60000, Math.floor((Number(quiz && quiz.durationMinutes) || 60) * 60000));
  }

  function sessionExpiresAtMs(sessionRow, quiz) {
    if (!sessionRow || !sessionRow.startedMs) return 0;
    return sessionRow.startedMs + sessionDurationMs(quiz);
  }

  function isSessionExpired(sessionRow, quiz) {
    var exp = sessionExpiresAtMs(sessionRow, quiz);
    return exp > 0 && Date.now() >= exp;
  }

  async function fetchUserSessions(quizId) {
    try {
      if (isTeacherPreview()) return [];
      if (!state.user || !window.supabase) return [];
      var query = window.supabase
        .from("quiz_attempts")
        .select("id,status,started_at,finished_at,startedAt,submittedAt,quiz_id,quizId,quizTitle,answers")
        .limit(60);
      if (state.user.email) {
        query = query.or("user_id.eq." + state.user.uid + ",userEmail.eq." + state.user.email);
      } else {
        query = query.eq("user_id", state.user.uid);
      }
      var res = await query;
      if (res.error || !res.data) return [];
      var out = [];
      res.data.forEach(function (row) {
        var s = normalizeSessionRow(row);
        if (!s || !s.id) return;
        if (quizId && s.quizId !== String(quizId)) return;
        out.push(s);
      });
      out.sort(function (a, b) { return (b.startedMs || 0) - (a.startedMs || 0); });
      return out;
    } catch (e) {
      return [];
    }
  }

  async function fetchUserGrants(quizId) {
    // Returns { grants: [...ms...], unavailable: bool }. Unavailable means the
    // quiz_retakes table (migration 019) does not exist yet .  callers fail open.
    try {
      if (!state.user || !window.supabase || !quizId) return { grants: [], unavailable: true };
      var res = await window.supabase
        .from("quiz_retakes")
        .select("granted_at")
        .eq("quiz_id", quizId)
        .eq("user_id", state.user.uid)
        .order("granted_at", { ascending: false })
        .limit(20);
      if (res.error) {
        var msg = String((res.error && (res.error.message || res.error.code)) || "");
        if (/42P01|does not exist|relation|schema cache/i.test(msg)) {
          return { grants: [], unavailable: true };
        }
        return { grants: [], unavailable: false };
      }
      return {
        grants: (res.data || []).map(function (g) { return new Date(g.granted_at).getTime(); }).filter(function (t) { return !isNaN(t); }),
        unavailable: false
      };
    } catch (e) {
      return { grants: [], unavailable: true };
    }
  }

  async function finalizeSessionRow(sessionRowId) {
    // Best-effort lazy auto-finalize (needs migration 019 update_own policy).
    try {
      if (!sessionRowId || !window.supabase) return false;
      var res = await window.supabase
        .from("quiz_attempts")
        .update({ status: "auto_submitted", finished_at: new Date().toISOString() })
        .eq("id", sessionRowId);
      return !res.error;
    } catch (e) {
      return false;
    }
  }

  async function insertSessionRow(quiz) {
    if (isTeacherPreview()) return null;
    try {
      if (!state.user || !quiz || !window.supabase) return null;
      var nowIso = new Date().toISOString();
      var payload = {
        user_id: state.user.uid,
        quiz_id: quiz.id,
        status: "in_progress",
        started_at: nowIso,
        answers: {},
        quizId: quiz.id,
        quizTitle: quiz.title || "",
        userEmail: state.user.email || "",
        studentName: getDisplayName(state.userData || {}, state.user),
        startedAt: nowIso
      };
      var res = await window.supabase.from("quiz_attempts").insert(payload).select("id").maybeSingle();
      if (res.error || !res.data) return null;
      return String(res.data.id || "") || null;
    } catch (e) {
      return null;
    }
  }

  async function saveSessionHeartbeat() {
    heartbeatTimeout = null;
    try {
      if (!state.sessionRowId || !state.currentQuiz || state.submitting) return;
      if (!window.supabase) return;
      await window.supabase
        .from("quiz_attempts")
        .update({ answers: buildAnswerPayload() })
        .eq("id", state.sessionRowId);
    } catch (e) {
      // update_own policy (migration 019) may not exist yet .  local draft
      // autosave above already preserved the answers on this device.
    }
  }

  function scheduleSessionHeartbeat() {
    if (!state.currentQuiz || state.submitting) return;
    if (heartbeatTimeout) clearTimeout(heartbeatTimeout);
    heartbeatTimeout = setTimeout(saveSessionHeartbeat, 10000);
  }

  function startHeartbeatLoop() {
    stopHeartbeatLoop();
    heartbeatInterval = setInterval(saveSessionHeartbeat, 45000);
  }

  function stopHeartbeatLoop() {
    if (heartbeatTimeout) { clearTimeout(heartbeatTimeout); heartbeatTimeout = null; }
    if (heartbeatInterval) { clearInterval(heartbeatInterval); heartbeatInterval = null; }
  }

  // Gate for starting (or resuming) a run. The rule is the quiz's own
  // settings.attemptsAllowed: 1 (the default) is a single attempt, 0 is
  // unlimited, n is n attempts. A teacher retake grant newer than the last
  // attempt always unlocks one more run.
  //
  // Fail-safe: unexpected exceptions still allow the start so a client bug can
  // never lock a student out. The count itself is enforced authoritatively by
  // the quiz_attempts insert trigger (migration 030), so this gate exists to
  // explain the rule rather than to be the only thing holding it.
  // Returns { allowed, reason, resumeRow }.
  async function checkStartPermission(quiz) {
    try {
      if (isTeacherPreview()) return { allowed: true };
      if (!quiz) return { allowed: false, reason: "Quiz not found." };
      var allowedCount = normalizeAttemptsAllowed(quiz.settings);
      var sessions = await fetchUserSessions(quiz.id);
      var latest = sessions.length ? sessions[0] : null;
      if (!latest) return { allowed: true };

      // A run still in flight is always resumable, whatever the limit.
      if (latest.status === "in_progress" && !isSessionExpired(latest, quiz)) {
        return { allowed: true, resume: true, resumeRow: latest };
      }
      // A run that ran out of time is closed now and counts as used below.
      if (latest.status === "in_progress") {
        await finalizeSessionRow(latest.id);
      } else if (!SESSION_FINAL[latest.status] && latest.status !== "auto_submitted") {
        return { allowed: true }; // legacy/unknown rows never block
      }

      if (allowedCount === 0) return { allowed: true }; // unlimited

      // Each session row is one started run. A resumed run reuses its row, so
      // this is the number of attempts the student has begun.
      var used = sessions.length;
      if (used < allowedCount) return { allowed: true };

      var grantInfo = await fetchUserGrants(quiz.id);
      var lastStart = latest.startedMs || 0;
      if (!grantInfo.unavailable
        && grantInfo.grants.some(function (g) { return g > lastStart; })) {
        return { allowed: true };
      }
      return { allowed: false, reason: attemptLimitReason(allowedCount, latest) };
    } catch (e) {
      console.warn("Start-permission check failed open:", e);
      return { allowed: true };
    }
  }

  function attemptLimitReason(allowedCount, latest) {
    var timedOut = !!latest && (latest.status === "in_progress" || latest.status === "auto_submitted");
    var what = allowedCount === 1 ? "one attempt" : (allowedCount + " attempts");
    if (timedOut) {
      return "This attempt timed out and was finalized. Ask your teacher to grant a retake.";
    }
    return "You have used your " + what + " for this quiz. Ask your teacher to grant a retake.";
  }

  // Ready-screen briefing: how many attempts this student has left. Pairs
  // checkStartPermission's verdict with the raw counts so the attempts line
  // and the Start gate can never disagree (grants, legacy rows, an in-flight
  // resume all flow through the same gate). Returns null on failure — the
  // ready line then stays empty instead of showing a possibly wrong number.
  async function getAttemptInfo(quiz) {
    try {
      if (isTeacherPreview()) {
        return { allowedCount: 0, used: 0, remaining: null, unlimited: true, resumable: false, allowed: true, reason: "" };
      }
      if (!quiz) return null;
      var allowedCount = normalizeAttemptsAllowed(quiz.settings);
      var sessions = await fetchUserSessions(quiz.id);
      var used = sessions.length;
      var latest = sessions.length ? sessions[0] : null;
      var resumable = !!(latest && latest.status === "in_progress" && !isSessionExpired(latest, quiz));
      var perm = await checkStartPermission(quiz);
      var unlimited = allowedCount === 0;
      return {
        allowedCount: allowedCount,
        used: used,
        remaining: unlimited ? null : Math.max(0, allowedCount - used),
        unlimited: unlimited,
        resumable: resumable,
        allowed: !!perm.allowed,
        reason: perm.reason || ""
      };
    } catch (e) {
      return null;
    }
  }

  // All own in_progress sessions (any quiz) + local drafts, merged newest-first.
  // Used by the hub resume banner. Durations resolve hub-side via quiz data.
  async function listActiveSessions() {
    var out = [];
    var seenQuiz = {};
    // quizId -> finish time of the newest final attempt. A run that has been
    // handed in or auto-finalized must never resurface as resumable, even if its
    // in_progress row is still open (rows left behind by older builds, or by a
    // client that failed to close them).
    var finalByQuiz = {};
    var uid = state.user && state.user.uid ? String(state.user.uid) : "";
    try {
      try {
        if (uid && window.supabase) {
          var fq = window.supabase
            .from("quiz_attempts")
            .select("id,quiz_id,quizId,status,started_at,startedAt,finished_at,submittedAt")
            .in("status", ["submitted", "auto_submitted"])
            .limit(60);
          fq = state.user.email
            ? fq.or("user_id.eq." + uid + ",userEmail.eq." + state.user.email)
            : fq.eq("user_id", uid);
          var fres = await fq;
          (fres.data || []).forEach(function (row) {
            var s = normalizeSessionRow(row);
            if (!s || !s.quizId) return;
            var when = s.finishedMs || s.startedMs || 0;
            if (!finalByQuiz[s.quizId] || when > finalByQuiz[s.quizId]) {
              finalByQuiz[s.quizId] = when;
            }
          });
        }
      } catch (e) { /* final-attempt lookup is advisory only */ }
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var key = null;
          try { key = localStorage.key(i); } catch (e) { key = null; }
          if (!key || key.indexOf("studentQuizDraft_") !== 0) continue;
          // Drafts are keyed studentQuizDraft_<uid>_<quizId>; ignore another
          // account's leftovers on a shared browser.
          if (uid && key.indexOf("studentQuizDraft_" + uid + "_") !== 0) continue;
          var payload = null;
          try { payload = JSON.parse(localStorage.getItem(key)); } catch (e) { payload = null; }
          if (!payload || !payload.quizId || !payload.startedAtMs) continue;
          var qid = String(payload.quizId);
          var localStart = Number(payload.startedAtMs) || 0;
          if (finalByQuiz[qid] && finalByQuiz[qid] >= localStart) {
            // Superseded: drop the orphaned draft instead of offering a resume.
            try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
            continue;
          }
          seenQuiz[qid] = true;
          out.push({
            source: "local",
            key: key,
            quizId: qid,
            title: String(payload.quizTitle || ""),
            startedAtMs: localStart,
            durationMs: Math.max(0, Math.floor((Number(payload.durationMinutes) || 0) * 60000)),
            sessionRowId: payload.sessionRowId || null,
            answers: payload.answers || null,
            questionIndex: (typeof payload.currentQuestionIndex === "number") ? payload.currentQuestionIndex : 0
          });
        }
      } catch (e) {}
      if (state.user && window.supabase) {
        var q = window.supabase
          .from("quiz_attempts")
          .select("id,quiz_id,quizId,quizTitle,status,started_at,startedAt,answers")
          .eq("status", "in_progress")
          .limit(30);
        q = state.user.email
          ? q.or("user_id.eq." + state.user.uid + ",userEmail.eq." + state.user.email)
          : q.eq("user_id", state.user.uid);
        var res = await q;
        (res.data || []).forEach(function (row) {
          var s = normalizeSessionRow(row);
          if (!s || !s.id || !s.quizId) return;
          if (finalByQuiz[s.quizId] && finalByQuiz[s.quizId] >= (s.startedMs || 0)) {
            // Already handed in. Left in place rather than rewritten: closing it
            // with a final status would present a second, scoreless "Completed"
            // row to the teacher roster, which keeps the newest started_at for
            // each student. Suppressing it here is enough to stop the bogus
            // resume card.
            return;
          }
          if (seenQuiz[s.quizId]) {
            for (var k = 0; k < out.length; k++) {
              if (out[k].quizId === s.quizId && !out[k].sessionRowId) out[k].sessionRowId = s.id;
            }
            return;
          }
          seenQuiz[s.quizId] = true;
          out.push({
            source: "server",
            key: null,
            quizId: s.quizId,
            title: s.title,
            startedAtMs: s.startedMs,
            durationMs: 0,
            sessionRowId: s.id,
            answers: s.answers,
            questionIndex: 0
          });
        });
      }
    } catch (e) {}
    out.sort(function (a, b) { return (b.startedAtMs || 0) - (a.startedAtMs || 0); });
    return out;
  }

  // ── Intentional-exit confirmation (own modal so it works on any page) ──
  // Intentionally mirrors #confirmSubmitModal's card so both take-page
  // dialogs look like one family (and inherit its theme handling).
  function ensureExitQuizModal() {
    var modal = document.getElementById("exitQuizModal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "exitQuizModal";
    modal.className = "hidden fixed inset-0 flex items-center justify-center";
    modal.style.zIndex = "1000";
    modal.innerHTML = ""
      + "<div class='absolute inset-0 bg-black/40' data-exit-backdrop='1' style='z-index:1000;'></div>"
      + "<div class='bg-white rounded-xl p-6 max-w-lg w-full mx-4 modal-content' role='dialog' aria-modal='true' aria-labelledby='exitQuizModalTitle' style='z-index:1001; position:relative; background:var(--surface); color:var(--ink);'>"
      + "<h3 id='exitQuizModalTitle' class='text-lg font-bold text-slate-900 mb-2'>Submit Quiz?</h3>"
      + "<p id='exitQuizModalMessage' class='confirm-text text-slate-600 mb-4'></p>"
      + "<div class='flex justify-end gap-3'>"
      + "<button id='exitQuizKeepBtn' class='confirm-cancel px-4 py-2 rounded bg-slate-100 text-slate-700 font-semibold' type='button'>Keep Taking</button>"
      + "<button id='exitQuizSubmitBtn' class='confirm-proceed px-4 py-2 rounded bg-rose-600 text-white font-semibold' type='button'>Submit &amp; Exit</button>"
      + "</div>"
      + "</div>";
    document.body.appendChild(modal);
    modal.addEventListener("click", function (event) {
      var t = event.target;
      if (t === modal || (t && t.getAttribute && t.getAttribute("data-exit-backdrop") === "1")) {
        closeExitQuizModal();
      }
    });
    return modal;
  }

  function closeExitQuizModal() {
    var modal = document.getElementById("exitQuizModal");
    if (!modal) return;
    modal.classList.add("hidden");
    modal.setAttribute("aria-hidden", "true");
  }

  function showExitQuizModal(unansweredCount, onSubmitExit) {
    var modal = ensureExitQuizModal();
    if (!modal) {
      if (typeof onSubmitExit === "function") onSubmitExit();
      return;
    }
    var message = modal.querySelector("#exitQuizModalMessage");
    if (message) {
      message.textContent = unansweredCount > 0
        ? "Submit Quiz? You have " + unansweredCount + " unanswered item" + (unansweredCount === 1 ? "" : "s") + ". Leaving now will submit your current progress and finalize your attempt."
        : "Submit Quiz? All questions are answered. Leaving now will submit your answers and finalize your attempt.";
    }
    var keepBtn = modal.querySelector("#exitQuizKeepBtn");
    var submitBtn = modal.querySelector("#exitQuizSubmitBtn");
    if (keepBtn) keepBtn.onclick = function () { closeExitQuizModal(); };
    if (submitBtn) submitBtn.onclick = function () {
      closeExitQuizModal();
      try { if (typeof onSubmitExit === "function") onSubmitExit(); } catch (e) {}
    };
    modal.classList.remove("hidden");
    modal.setAttribute("aria-hidden", "false");
  }

  function requestExitQuiz() {
    if (!state.currentQuiz || state.submitting) {
      window.location.href = "studentQuiz.html";
      return;
    }
    var unanswered = 0;
    try {
      unanswered = Math.max(0, state.currentQuiz.questions.length - getAnsweredCount());
    } catch (e) { unanswered = 0; }
    showExitQuizModal(unanswered, function () { submitQuiz(); });
    return;
  }

  function getAnsweredCount() {
    if (!state.currentQuiz) {
      return 0;
    }

    return state.currentQuiz.questions.reduce(function (count, question) {
      const value = state.answers[question.id];
      if (value == null) {
        return count;
      }
      if (typeof value === "string" && value.trim() === "") {
        return count;
      }
      return count + 1;
    }, 0);
  }

  function updateProgressUI() {
    if (!state.currentQuiz) {
      elements.progressText.textContent = "0 of 0 answered";
      elements.progressBar.style.width = "0%";
      return;
    }

    const total = state.currentQuiz.questions.length;
    const answered = getAnsweredCount();
    const percent = total ? Math.round((answered / total) * 100) : 0;

    elements.progressText.textContent = answered + " of " + total + " answered";
    elements.progressBar.style.width = percent + "%";
    if (elements.progressBar) {
      try {
        elements.progressBar.setAttribute('aria-valuenow', String(percent));
        elements.progressBar.setAttribute('aria-valuetext', percent + '%');
      } catch (e) { /* ignore in legacy environments */ }
    }

    const unanswered = total - answered;
    elements.submitSummary.textContent = "Answered " + answered + " out of " + total + " questions." +
      (unanswered > 0 ? " You still have " + unanswered + " unanswered question" + (unanswered > 1 ? "s" : "") + "." : "");
  }

  function buildNavigator() {
    const fragment = document.createDocumentFragment();

    state.currentQuiz.questions.forEach(function (question, index) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = String(index + 1);
      button.dataset.index = String(index);
      button.className = "w-full aspect-square flex items-center justify-center font-bold rounded-lg text-sm transition";
      button.addEventListener("click", function () {
        state.currentQuestionIndex = index;
        renderCurrentQuestion();
      });
      fragment.appendChild(button);
    });

    elements.questionNavigator.innerHTML = "";
    elements.questionNavigator.appendChild(fragment);
  }

  function refreshNavigatorClasses() {
    const buttons = elements.questionNavigator.querySelectorAll("button");

    buttons.forEach(function (button) {
      const idx = Number(button.dataset.index);
      const question = state.currentQuiz.questions[idx];
      const isCurrent = idx === state.currentQuestionIndex;
      const answerValue = state.answers[question.id];
      const answered = answerValue != null && (typeof answerValue !== "string" || answerValue.trim() !== "");

      button.className = "w-full aspect-square flex items-center justify-center font-bold rounded-lg text-sm transition";

      if (isCurrent) {
        button.classList.add("bg-indigo-600", "text-white");
      } else if (answered) {
        button.classList.add("bg-teal-50", "text-teal-700", "border", "border-teal-200", "hover:bg-teal-100");
      } else {
        button.classList.add("bg-slate-100", "text-slate-600", "hover:bg-slate-200");
      }
    });
  }

  function setAnswerForQuestion(question, value) {
    state.answers[question.id] = value;
    // show quick saving feedback
    try {
      setAutoSaveFeedback('Saving…', 'neutral');
      saveDraftToStorage();
      setAutoSaveFeedback('Saved', 'success');
    } catch (e) {
      console.warn('Auto-save failed', e);
      setAutoSaveFeedback('Save failed', 'error');
    }
    scheduleSessionHeartbeat();

    refreshNavigatorClasses();
    updateProgressUI();
  }

  function renderOptions(question) {
    elements.choiceOptions.innerHTML = "";

    question.options.forEach(function (option, idx) {
      const label = document.createElement("label");
      label.className = "p-5 border-2 border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50 rounded-2xl flex items-start gap-4 cursor-pointer group transition choice-item";

      const input = document.createElement("input");
      input.type = "radio";
      input.name = "questionOption";
      input.value = String(idx);
      input.className = "w-5 h-5 mt-0.5 cursor-pointer";
      input.checked = String(state.answers[question.id]) === String(idx);
      input.addEventListener("change", function () {
        setAnswerForQuestion(question, input.value);
      });

      const textWrap = document.createElement("div");
      textWrap.className = "font-medium text-slate-700 group-hover:text-indigo-700";
      textWrap.textContent = String.fromCharCode(65 + idx) + ". " + option.text;

      label.appendChild(input);
      label.appendChild(textWrap);
      elements.choiceOptions.appendChild(label);
    });

    // staggered reveal for choices
    try {
      var children = Array.from(elements.choiceOptions.children || []);
      children.forEach(function (el, i) {
        el.classList.remove('show');
        el.style.transitionDelay = (i * 60) + 'ms';
      });
      setTimeout(function () {
        children.forEach(function (el) { el.classList.add('show'); });
      }, 40);
    } catch (e) { /* ignore */ }
  }

  // ── Code-question answer editor + sample-test wiring ──
  // The shared #shortAnswerInput serves short-answer/code-snippet/code-output
  // questions. CodeMirror mounts over it ONLY while a gradingKind code
  // question is showing; navigating away restores the plain textarea.
  function unmountAnswerCodeMirror() {
    try {
      var input = elements.shortAnswerInput;
      if (input && input._cm) {
        input._cm.toTextArea();
        input._cm = null;
        input.removeAttribute('data-cm-mounted');
        input.style.display = '';
      }
    } catch (e) { /* leave the plain textarea in place */ }
  }

  function hideCodeTestButton() {
    var row = document.getElementById("codeRunRow");
    var result = document.getElementById("codeTestResult");
    if (row) row.classList.add("hidden");
    if (result) result.textContent = "";
  }

  function wireCodeTestButton(question) {
    var btn = document.getElementById("codeTestBtn");
    var result = document.getElementById("codeTestResult");
    if (!btn || !result) return;
    document.getElementById("codeRunRow").classList.remove("hidden");
    result.textContent = "";
    btn.onclick = async function () {
      if (!window.AssemblyLabCodeJudge) { result.textContent = "Judge not loaded."; return; }
      var code = String(elements.shortAnswerInput.value || "");
      if (!code.trim()) { result.textContent = "Write some code first."; return; }
      btn.disabled = true;
      result.textContent = "Testing…";
      try {
        var r = await window.AssemblyLabCodeJudge.gradeSample(question, code);
        if (!r) { result.textContent = "No sample case for this question."; }
        else if (r.error) { result.textContent = "Error: " + r.error; }
        else { result.textContent = r.pass ? "Sample PASS" : "Sample FAIL — got " + JSON.stringify(r.actual) + ", expected " + JSON.stringify(r.expected); }
      } catch (e) { result.textContent = "Test error: " + e.message; }
      finally { btn.disabled = false; }
    };
  }

  function renderCurrentQuestion() {
    if (!state.currentQuiz || state.currentQuiz.questions.length === 0) {
      return;
    }

    const question = state.currentQuiz.questions[state.currentQuestionIndex];
    const totalQuestions = state.currentQuiz.questions.length;

    elements.currentQuestion.textContent = String(state.currentQuestionIndex + 1);
    elements.totalQuestions.textContent = String(totalQuestions);
    elements.questionNumberBadge.textContent = String(state.currentQuestionIndex + 1);
    elements.questionType.textContent = question.type.replace("-", " ");
    elements.questionPoints.textContent = question.points + (question.points === 1 ? " point" : " points");
    elements.questionPrompt.textContent = question.prompt;

    if (question.code) {
      elements.questionCodeBlock.textContent = question.code;
      elements.questionCodeBlock.classList.remove("hidden");
    } else {
      elements.questionCodeBlock.classList.add("hidden");
      elements.questionCodeBlock.textContent = "";
    }

    const usesTextAnswer = question.type === "short-answer" || question.type === "code-snippet" || question.type === "code-output";
    elements.shortAnswerWrap.classList.toggle("hidden", !usesTextAnswer);
    elements.choiceOptions.classList.toggle("hidden", usesTextAnswer);

    if (usesTextAnswer) {
      if (question.type === "code-output" && question.gradingKind) {
        // NEW modes: editor pre-filled with starter; the WHOLE text is the program.
        elements.shortAnswerInput.placeholder = "Write your 8086 code here…";
        var starter = question.starterCode || "";
        if (!String(state.answers[question.id] || "").trim()) {
          elements.shortAnswerInput.value = starter;
        } else {
          elements.shortAnswerInput.value = String(state.answers[question.id]);
        }
        var sample = (question.cases || []).filter(function (t) { return t.visible; })[0] || (question.cases || [])[0];
        if (question.gradingKind === "io") {
          var info = (starter ? "Starter:\n" + starter + "\n\n" : "") + (sample ? "Sample: input=" + JSON.stringify(sample.input) + " -> expected output:\n" + String(sample.output || "") : "No sample shown") + "\n(server grades all cases)";
          elements.questionCodeBlock.textContent = info;
        } else {
          elements.questionCodeBlock.textContent = (starter ? "Starter (fill the ____ blank):\n" + starter + "\n\n" : "") + "Expected output: " + String(question.expectedOutput || "");
        }
        elements.questionCodeBlock.classList.remove("hidden");
        elements.shortAnswerInput.style.height = "180px";
        // CodeMirror mount (safe no-op when CodeMirror missing)
        try {
          if (window.AssemblyLabEditor && elements.shortAnswerInput._cm) {
            elements.shortAnswerInput._cm.setValue(elements.shortAnswerInput.value);
            elements.shortAnswerInput._cm.refresh();
          } else if (window.AssemblyLabEditor) {
            elements.shortAnswerInput._cm = window.AssemblyLabEditor.mount(elements.shortAnswerInput, { height: '200px' });
            if (elements.shortAnswerInput._cm) {
              elements.shortAnswerInput._cm.on('change', function () {
                setAnswerForQuestion(question, elements.shortAnswerInput.value);
              });
            }
          }
        } catch (e) {}
        elements.shortAnswerInput.oninput = function () {
          setAnswerForQuestion(question, elements.shortAnswerInput.value);
        };
        wireCodeTestButton(question);
      } else if (question.type === "code-output") {
        // legacy: keep the EXISTING behavior (placeholder, sample AX/BX info)
        unmountAnswerCodeMirror();
        elements.shortAnswerInput.placeholder = "Write your 8086 code here (e.g. ADD AX, BX)...";
        var legacySample = (question.testCases || []).filter(function (t) { return t.visible; })[0] || (question.testCases || [])[0];
        var legacyInfo = (question.starterCode ? 'Starter:\n' + question.starterCode + '\n\n' : '') + (legacySample ? 'Sample: AX=' + ((legacySample.init || {}).AX) + ', BX=' + ((legacySample.init || {}).BX) + ' -> expect AX=' + ((legacySample.expected || {}).AX) + ' (+2 hidden cases)' : '3 test cases (1 sample + 2 hidden)');
        elements.questionCodeBlock.textContent = legacyInfo;
        elements.questionCodeBlock.classList.remove("hidden");
        elements.shortAnswerInput.oninput = function () {
          setAnswerForQuestion(question, elements.shortAnswerInput.value);
        };
        hideCodeTestButton();
      } else if (question.type === "code-snippet") {
        unmountAnswerCodeMirror();
        hideCodeTestButton();
        elements.shortAnswerInput.placeholder = "Type your answer based on the code snippet…";
      } else {
        unmountAnswerCodeMirror();
        hideCodeTestButton();
        elements.shortAnswerInput.placeholder = "Type your answer here…";
      }
      if (question.type !== "code-output" || !question.gradingKind) {
        elements.shortAnswerInput.value = String(state.answers[question.id] || "");
      }
      if (question.type !== "code-output" || !question.gradingKind) {
        elements.shortAnswerInput.style.height = "";
      }
      if (question.type !== "code-output") {
        elements.shortAnswerInput.oninput = function () {
          setAnswerForQuestion(question, elements.shortAnswerInput.value);
        };
      }
    } else {
      unmountAnswerCodeMirror();
      hideCodeTestButton();
      renderOptions(question);
    }

    // animate card and controls into view
    try {
      var article = document.querySelector('article.bg-white');
      if (article) {
        article.classList.remove('anim-enter', 'anim-show');
        void article.offsetWidth;
        article.classList.add('anim-enter');
        setTimeout(function () { article.classList.add('anim-show'); }, 20);
      }
    } catch (e) { /* ignore */ }

    elements.prevBtn.disabled = state.currentQuestionIndex === 0;
    elements.prevBtn.classList.toggle("opacity-40", elements.prevBtn.disabled);

    const isLastQuestion = state.currentQuestionIndex >= totalQuestions - 1;
    elements.nextBtn.classList.toggle("hidden", isLastQuestion);
    elements.submitCard.classList.toggle("hidden", !isLastQuestion);
    // show/hide floating next FAB for easy reach on small screens
    // FAB removed; no floating button to show/hide or position.

    refreshNavigatorClasses();
    updateProgressUI();
    lucide.createIcons();

    // Keep the current question in view when navigating (prev/next/dots/start).
    try {
      var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var card = document.querySelector('#quizWorkspace article');
      if (card && typeof card.scrollIntoView === 'function') {
        card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      }
    } catch (e) { /* ignore */ }
  }

  function setAutoSaveFeedback(message, tone) {
    if (!elements.autoSaveIndicator) return;
    try {
      elements.autoSaveIndicator.textContent = message;
      elements.autoSaveIndicator.classList.remove('text-rose-600', 'text-emerald-600', 'text-slate-500');
      if (tone === 'error') {
        elements.autoSaveIndicator.classList.add('text-rose-600');
      } else if (tone === 'success') {
        elements.autoSaveIndicator.classList.add('text-emerald-600');
      } else {
        elements.autoSaveIndicator.classList.add('text-slate-500');
      }
    } catch (e) { /* ignore */ }

    if (autoSaveTimeout) clearTimeout(autoSaveTimeout);
    autoSaveTimeout = setTimeout(function () {
      try {
        if (elements.autoSaveIndicator) {
          elements.autoSaveIndicator.textContent = '';
          elements.autoSaveIndicator.classList.remove('text-emerald-600', 'text-rose-600');
          elements.autoSaveIndicator.classList.add('text-slate-500');
        }
      } catch (e) { /* ignore */ }
    }, 2500);
  }

  // ── Scoring ──────────────────────────────────────────────────────────
  // The rule-based algorithm lives in js/grading-rules.js so the browser and the
  // Node judge share one implementation. This file supplies only what is
  // runtime-specific: the server-judged score and the attempt totals.
  var GradingRules = window.AssemblyLabGrading;
  if (!GradingRules) {
    // Without it nothing can be scored. Load js/grading-rules.js before this file.
    console.error("grading-rules.js is not loaded: quiz grading is unavailable.");
  }
  var scoreObjective = GradingRules ? GradingRules.scoreObjective : function () { return null; };
  var hasScorableAnswer = GradingRules ? GradingRules.hasScorableAnswer : function () { return false; };
  var isPass = GradingRules ? GradingRules.isPass : function () { return false; };

  // Points for one question: server-judged code, or an objective rule.
  function scoreQuestion(question, answerValue) {
    if (answerValue == null || String(answerValue).trim() === "") return null;
    if (question.type === "code-output") {
      // Only io/completion are gradable, and only the server judge can score
      // them (it holds the hidden cases). Anything else is ungradable — see
      // hasScorableAnswer — and contributes nothing either way.
      if (!question.gradingKind) return null;
      // Authoritative server score, set at submit; null before then.
      return (state.authoritativeScores && state.authoritativeScores[question.id] != null)
        ? state.authoritativeScores[question.id]
        : null;
    }
    return scoreObjective(question, answerValue);
  }

  // A code question the judge could not score because the grading service was
  // unavailable. Its earnedPoints is null, so it is also dropped from the
  // denominator: an outage must not be charged to the student. A blank answer is
  // NOT this case — that scores 0 and stays counted. Neither is a refusal to
  // grade (rate limit, expired session): those stay counted, because otherwise
  // triggering one would be a way to drop a wrong answer from your own score.
  function isUngradedByJudge(question) {
    return !!(question
      && question.type === "code-output"
      && question.gradingKind
      && state.judgeExcludable
      && state.judgeExcludable[question.id] === true
      && state.authoritativeScores
      && state.authoritativeScores[question.id] == null);
  }

  function calculateSubmissionResult() {
    const questions = state.currentQuiz.questions;

    const totalPoints = questions.reduce(function (sum, question) {
      return sum + question.points;
    }, 0);

    const autoGradablePoints = questions.reduce(function (sum, question) {
      if (!hasScorableAnswer(question) || isUngradedByJudge(question)) {
        return sum;
      }
      return sum + question.points;
    }, 0);

    const earnedPoints = questions.reduce(function (sum, question) {
      const score = scoreQuestion(question, state.answers[question.id]);
      if (score == null) {
        return sum;
      }
      return sum + score;
    }, 0);

    const answeredCount = getAnsweredCount();
    const manualReviewCount = questions.reduce(function (sum, question) {
      return hasScorableAnswer(question) ? sum : sum + 1;
    }, 0);
    const ungradedByJudgeCount = questions.reduce(function (sum, question) {
      return isUngradedByJudge(question) ? sum + 1 : sum;
    }, 0);

    return {
      totalPoints: totalPoints,
      autoGradablePoints: autoGradablePoints,
      earnedPoints: earnedPoints,
      totalQuestions: questions.length,
      answeredCount: answeredCount,
      manualReviewCount: manualReviewCount,
      ungradedByJudgeCount: ungradedByJudgeCount,
      percent: autoGradablePoints > 0 ? Math.round((earnedPoints / autoGradablePoints) * 100) : null
    };
  }

  function buildAnswerPayload() {
    const payload = {};

    state.currentQuiz.questions.forEach(function (question) {
      const questionScore = scoreQuestion(question, state.answers[question.id]);
      payload[question.id] = {
        answer: state.answers[question.id] != null ? state.answers[question.id] : null,
        prompt: question.prompt,
        type: question.type,
        points: question.points,
        earnedPoints: questionScore,
        // Recorded for the teacher view. Defaults to the same keyword rule the
        // scorer falls back to, so a stored record never claims "manual" for a
        // question that was in fact auto-graded.
        gradingRule: question.gradingRule || { mode: "keyword" }
      };
    });

    return payload;
  }

  // Modal helpers
  function showSubmitConfirmModal(unanswered, onConfirm) {
    try {
      var modal = document.getElementById('confirmSubmitModal');
      if (!modal) return false;
      var txt = modal.querySelector('.confirm-text');
      var cancelBtn = modal.querySelector('.confirm-cancel');
      var proceedBtn = modal.querySelector('.confirm-proceed');
      if (txt) {
        if (unanswered > 0) {
          txt.textContent = 'You still have ' + unanswered + ' unanswered question' + (unanswered > 1 ? 's' : '') + '. Are you sure you want to submit?';
        } else {
          txt.textContent = 'Are you sure you want to submit your quiz? You will not be able to change answers after submitting.';
        }
      }
      modal.classList.remove('hidden');
      // attach handlers
      cancelBtn.onclick = function () { modal.classList.add('hidden'); };
      proceedBtn.onclick = function () {
        modal.classList.add('hidden');
        try { if (typeof onConfirm === 'function') onConfirm(); } catch (e) { console.error(e); }
      };
      return true;
    } catch (e) { console.warn('showSubmitConfirmModal error', e); return false; }
  }

  function showResultModal(result, message, onClose) {
    try {
      var modal = document.getElementById('resultModal');
      if (!modal) {
        if (typeof onClose === 'function') onClose();
        return;
      }
      var scoreEl = modal.querySelector('.result-score');
      var msgEl = modal.querySelector('.result-message');
      var closeBtn = modal.querySelector('.result-close');
      if (scoreEl) {
        scoreEl.textContent = (result.earnedPoints != null ? result.earnedPoints : 0) + ' / ' + (result.autoGradablePoints != null ? result.autoGradablePoints : result.totalPoints);
      }
      if (msgEl) msgEl.textContent = message || '';
      modal.classList.remove('hidden');
      // Launch confetti for a passing score, using the shared pass mark.
      try {
        var passed = false;
        if (result && typeof result.percent === 'number') {
          passed = isPass(result.percent);
        } else if (result && typeof result.earnedPoints === 'number' && typeof result.autoGradablePoints === 'number') {
          passed = (result.autoGradablePoints > 0) && isPass((result.earnedPoints / result.autoGradablePoints) * 100);
        }
        if (passed) {
          try { launchConfetti(40); } catch (e) { /* ignore confetti errors */ }
        }
      } catch (e) {}
      closeBtn.onclick = function () {
        modal.classList.add('hidden');
        try { if (typeof onClose === 'function') onClose(); } catch (e) { console.error(e); }
      };
    } catch (e) { console.warn('showResultModal error', e); if (typeof onClose === 'function') onClose(); }
  }

  // Lightweight confetti: append small colored pieces to #confettiContainer
  function launchConfetti(count) {
    try {
      count = Number(count) || 32;
      var container = document.getElementById('confettiContainer');
      if (!container) {
        // create if missing
        container = document.createElement('div');
        container.id = 'confettiContainer';
        container.setAttribute('aria-hidden', 'true');
        document.body.appendChild(container);
      }

      var colors = ['#FF6B6B','#FFD166','#6EE7B7','#60A5FA','#C084FC','#FF8A5B'];
      for (var i = 0; i < count; i++) {
        (function(i){
          var piece = document.createElement('div');
          piece.className = 'confetti-piece';
          var color = colors[Math.floor(Math.random()*colors.length)];
          piece.style.background = color;
          // random horizontal start
          piece.style.left = Math.round(Math.random()*100) + 'vw';
          // small random size
          var w = 6 + Math.round(Math.random()*10);
          var h = Math.round(w * (1.4 + Math.random()*0.6));
          piece.style.width = w + 'px';
          piece.style.height = h + 'px';
          // random rotation and skew
          var delay = Math.round(Math.random()*300);
          var duration = 1100 + Math.round(Math.random()*900);
          piece.style.animation = 'confetti-drop ' + duration + 'ms cubic-bezier(.2,.8,.3,1) ' + delay + 'ms both, confetti-sway ' + (800 + Math.round(Math.random()*600)) + 'ms ease-in-out ' + delay + 'ms infinite';
          container.appendChild(piece);
          // remove after animation
          setTimeout(function(){ try { container.removeChild(piece); } catch(e){} }, duration + delay + 200);
        })(i);
      }
    } catch (e) { console.warn('launchConfetti error', e); }
  }

  // ── Authoritative server judge for code questions ──
  async function authBearer() {
    try {
      var sess = await window.supabase.auth.getSession();
      return (sess && sess.data && sess.data.session && sess.data.session.access_token) || null;
    } catch (e) { return null; }
  }

  // Authoritative server grading for gradingKind code questions. Returns
  // { scores: {qid: number|null}, failed: boolean }. A null score means the
  // judge could not grade it (offline/401); those items are then left out of the
  // attempt's total instead of counting as 0, so a judge outage cannot cost a
  // student marks. There is no pending_review fallback: grading is automatic.
  // Why a judge call failed, from the response alone. This distinguishes OUR
  // handler refusing a request from there being no handler at all: the judge always
  // answers with JSON, so a non-JSON 4xx came from something else (a static dev
  // server, a proxy) and retrying it can never succeed.
  async function classifyJudgeFailure(resp) {
    var status = Number(resp && resp.status) || 0;
    if (status === 401 || status === 403) return "unauthorized";
    if (status === 429) return "rate_limited";
    var payload = null;
    try { payload = await resp.clone().json(); } catch (e) { payload = null; }
    var detail = String((payload && payload.error) || "");
    if (status >= 500) return "unavailable";           // cold start, or a crash
    if (status === 400) return "payload_rejected";     // over the 5000-char cap
    if (status === 404) {
      if (!payload) return "no_endpoint";              // not our API
      if (/not auto-gradable/i.test(detail)) return "question_ungradable";
      return "quiz_missing";
    }
    // 405 is a static file server rejecting a POST (Live Server, for instance):
    // there is nothing at /api/judge to retry.
    if (status === 405 || !payload) return "no_endpoint";
    return "unavailable";
  }

  // Only a transport or availability failure is worth retrying, and only such a
  // failure may be excluded from an attempt total (see judgeExcludable). A refusal
  // — rate limit, expired session, rejected payload, a missing endpoint — is
  // permanent for this request: retrying only delays the message, and excluding the
  // item would let a wrong answer be dropped from the student's own score.
  var JUDGE_TRANSIENT = { unavailable: 1 };

  async function judgeRemoteCodeQuestions(questions) {
    var scores = {};
    var failed = false;
    var token = await authBearer();
    state.judgeFailure = token ? "" : "unauthorized";
    // qid -> true when the failure was a genuine availability problem (network,
    // timeout, 5xx). Only those may be excluded from a total; a 429/401 means the
    // answer was never allowed to be assessed, and treating that as "ungradable"
    // would let a student inflate their own score by exhausting the rate limit
    // and then letting the timer close the run.
    state.judgeExcludable = {};
    for (var i = 0; i < questions.length; i++) {
      var q = questions[i];
      if (q.type !== "code-output" || !q.gradingKind) continue;
      var answer = state.answers[q.id];
      if (answer == null || String(answer).trim() === "") { scores[q.id] = 0; continue; }
      if (!token) { scores[q.id] = null; state.judgeExcludable[q.id] = false; failed = true; continue; }
      var graded = null;
      var reason = "";
      // Retry with backoff, but only a genuine availability failure. The judge
      // is deterministic, so a transport blip is worth retrying; a refusal is not.
      var backoff = [400, 1200, 2500];
      for (var attempt = 0; attempt <= backoff.length && graded == null; attempt++) {
        try {
          var resp = await fetch("/api/judge", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
            body: JSON.stringify({ quizId: state.currentQuiz.id, questionId: q.id, sourceCode: String(answer) })
          });
          if (resp.ok) {
            var data = await resp.json();
            graded = Number(data.earnedPoints) || 0;
            state.liveJudgeSummary = state.liveJudgeSummary || {};
            state.liveJudgeSummary[q.id] = { passed: data.passed, total: data.total, kind: data.gradingKind };
          } else {
            reason = await classifyJudgeFailure(resp);
          }
        } catch (e) {
          reason = "unavailable";   // no response at all: network, DNS, timeout
        }
        if (graded == null) {
          // Keep the most specific reason for the student-facing message.
          if (!state.judgeFailure || state.judgeFailure === "unavailable") state.judgeFailure = reason;
          if (!JUDGE_TRANSIENT[reason]) break;   // permanent: stop retrying
          if (attempt < backoff.length) await new Promise(function (r) { setTimeout(r, backoff[attempt]); });
        }
      }
      if (graded == null) {
        scores[q.id] = null;
        state.judgeExcludable[q.id] = (reason === "unavailable");
        failed = true;
      } else {
        scores[q.id] = graded;
      }
    }
    return { scores: scores, failed: failed };
  }

  async function submitQuiz(options) {
    if (!state.currentQuiz || state.submitting) {
      return;
    }
    var timeoutSubmit = !!(options && options.timeout);

    state.submitting = true;
    elements.submitBtn.disabled = true;
    elements.submitBtn.classList.add("opacity-60", "cursor-not-allowed");
    elements.submitBtn.textContent = "Submitting…";

    try {
      // Authoritative judge for code questions BEFORE composing the payload.
      const remoteJudge = await judgeRemoteCodeQuestions(state.currentQuiz.questions);
      state.authoritativeScores = remoteJudge.scores;
      state.judgeUnavailable = remoteJudge.failed;

      // Grading is automatic and rule-based, so it has no "unfinished" state: a
      // code item either grades or the grading service could not be reached, and
      // the latter must never be recorded as a result. An attempt whose code was
      // never assessed would either silently cost the student those marks or
      // silently drop them from the total, and dropping them is exploitable
      // (make the judge fail, raise your own score). So refuse to submit and let
      // the student press Submit again: the answers stay in the local draft, so
      // nothing is lost and the retry grades them properly.
      // A timed-out run cannot be deferred (the timer already closed it), so that
      // path records what it has and excludes the ungraded items.
      if (remoteJudge.failed && !timeoutSubmit) {
        throw new Error("JUDGE_UNAVAILABLE:" + String(state.judgeFailure || "unavailable"));
      }

      const result = calculateSubmissionResult();
      // Teacher preview: grade locally, never write quiz_attempts.
      if (isTeacherPreview()) {
        state.submitting = false;
        if (elements.submitBtn) {
          elements.submitBtn.disabled = false;
          elements.submitBtn.classList.remove("opacity-60", "cursor-not-allowed");
          elements.submitBtn.textContent = "Submit Quiz";
        }
        var previewLine = "Preview score: " + result.earnedPoints + "/" + result.autoGradablePoints
          + (result.percent == null ? "" : " (" + result.percent + "%)") + ". Nothing was saved.";
        showResultModal(result, previewLine, function () {});
        return;
      }
      const durationSeconds = Math.max(1, Math.floor((Date.now() - state.startedAtMs) / 1000));
      const quizAuthorName =
        cleanAuthorName(state.currentQuiz.quizAuthorName)
        || deriveNameFromEmail(state.currentQuiz.quizAuthorEmail)
        || "";

      const submittedAtIso = new Date().toISOString();
      const startedAtIso = new Date(state.startedAtMs).toISOString();
      const submissionData = {
        quizId: state.currentQuiz.id,
        quizTitle: state.currentQuiz.title,
        quizAuthorUid: state.currentQuiz.quizAuthorUid || "",
        quizAuthorEmail: state.currentQuiz.quizAuthorEmail || "",
        quizAuthorName: quizAuthorName,
        userId: state.user.uid,
        userEmail: state.user.email || "",
        studentName: getDisplayName(state.userData || {}, state.user),
        answers: buildAnswerPayload(),
        startedAt: startedAtIso,
        submittedAt: submittedAtIso,
        durationSeconds: durationSeconds,
        totalQuestions: result.totalQuestions,
        answeredCount: result.answeredCount,
        totalPoints: result.totalPoints,
        autoGradablePoints: result.autoGradablePoints,
        earnedPoints: result.earnedPoints,
        percent: result.percent,
        // Every attempt is finalized: grading is automatic, so there is no
        // pending_review state and no run is ever left for a human. A run closed
        // by the timer with questions unanswered is flagged auto_submitted; an
        // item the grader could not reach is excluded from the total (only on
        // that forced-timeout path, and only for a genuine outage).
        status: (timeoutSubmit && (result.totalQuestions - result.answeredCount) > 0)
          ? "auto_submitted"
          : "submitted",
        quizType: state.currentQuiz.type,
        source: state.currentQuiz.source || { kind: "global" }
      };

      // Insert into Supabase quiz_attempts. Snake_case columns match the base
      // table schema; camelCase columns are what the teacher review UI reads.
      const insertPayload = {
        user_id: state.user.uid,
        quiz_id: state.currentQuiz.id,
        score: Number(result.earnedPoints) || 0,
        status: submissionData.status,
        answers: submissionData.answers,
        started_at: startedAtIso,
        finished_at: submittedAtIso,
        quizId: submissionData.quizId,
        quizTitle: submissionData.quizTitle,
        quizAuthorUid: submissionData.quizAuthorUid,
        quizAuthorEmail: submissionData.quizAuthorEmail,
        quizAuthorName: submissionData.quizAuthorName,
        userEmail: submissionData.userEmail,
        studentName: submissionData.studentName,
        startedAt: startedAtIso,
        submittedAt: submittedAtIso,
        durationSeconds: durationSeconds,
        totalQuestions: result.totalQuestions,
        answeredCount: result.answeredCount,
        totalPoints: result.totalPoints,
        autoGradablePoints: result.autoGradablePoints,
        earnedPoints: result.earnedPoints,
        percent: result.percent,
        quizType: state.currentQuiz.type
      };

      // One row per attempt. When the run has a session row, close it out in
      // place instead of inserting a second row and orphaning the in_progress
      // one — that orphan kept the hub offering "Resume Quiz" with a live
      // countdown for a quiz already handed in, and it made the teacher roster
      // pick between two rows for the same student (it keeps the newest
      // started_at, and both rows carry the session start).
      // Falls back to a plain insert when the row cannot be updated (RLS without
      // migration 019's update_own policy, or a row that no longer exists), so a
      // submission is never lost.
      let wroteFinal = false;
      if (state.sessionRowId) {
        const upd = await window.supabase
          .from("quiz_attempts")
          .update(insertPayload)
          .eq("id", state.sessionRowId)
          .select("id");
        if (upd.error) {
          console.warn("Session row update unavailable, inserting final row:", upd.error);
        } else if (upd.data && upd.data.length) {
          wroteFinal = true;
        }
      }
      if (!wroteFinal) {
        const { error: insertError } = await window.supabase
          .from("quiz_attempts")
          .insert(insertPayload);
        if (insertError) throw insertError;
      }
      clearDraftFromStorage();
      state.sessionRowId = null;
      state.pendingResumeRowId = null;
      stopHeartbeatLoop();
      state.authoritativeScores = null;
      state.judgeUnavailable = false;
      state.liveJudgeSummary = {};

      // Grading is automatic, so the student is told the score outright. The
      // "left out" note can only appear on a forced timeout close, where the
      // ungraded items had to be excluded for the run to finish.
      const ungraded = result.ungradedByJudgeCount || 0;
      const scoreLine = "Quiz submitted. Score: " + result.earnedPoints + "/" + result.autoGradablePoints
        + (result.percent == null ? "" : " (" + result.percent + "%)") + ".";
      const message = ungraded
        ? scoreLine + " " + ungraded + " code " + (ungraded === 1 ? "item" : "items")
          + " could not be graded automatically and " + (ungraded === 1 ? "was" : "were") + " left out of your score."
        : scoreLine;

      // Per-question code-judge feedback appended to the result message.
      var judgeLines = [];
      var liveSummary = state.liveJudgeSummary || {};
      state.currentQuiz.questions.forEach(function (question) {
        var entry = liveSummary[question.id];
        if (!entry) return;
        judgeLines.push('Code: ' + String(question.prompt || "").slice(0, 40) + (entry.kind === "completion"
          ? (entry.passed === entry.total ? " — passed" : " — failed")
          : " — passed " + entry.passed + "/" + entry.total + " cases"));
      });
      var fullMessage = judgeLines.length ? message + "\n" + judgeLines.join("\n") : message;

      // show result modal instead of alert
      showResultModal(result, fullMessage, function () {
        if (window.__QUIZ_TAKE_MODE) {
          window.location.href = "studentQuiz.html";
          return;
        }
        // non-take mode: close quiz and refresh list
        leaveQuiz();
        loadEntryStateData().catch(function () { /* ignore */ });
      });
    } catch (error) {
      console.error("Error submitting quiz:", error);
      // A grading outage is retryable and nothing is lost: the answers are in the
      // local draft, so say so precisely instead of a generic failure.
      const errText = String((error && error.message) || "");
      const judgeDown = errText.indexOf("JUDGE_UNAVAILABLE") === 0;
      const reason = judgeDown ? errText.split(":")[1] : "";
      // Each reason gets the instruction that can actually resolve it. Only
      // "unavailable" is retryable, so only it says to press Submit again — telling
      // a student to retry a missing endpoint or a rejected payload just makes them
      // loop forever.
      const JUDGE_MESSAGES = {
        no_endpoint: ["Grading is unavailable here",
          "The grading service could not be reached at this address, so code questions cannot be scored. If you are testing locally, start the backend with npm run dev and open the app on port 3000. Your answers are saved."],
        question_ungradable: ["A question cannot be graded",
          "One question in this quiz is not set up for automatic grading, so the quiz cannot be submitted. Please tell your teacher. Your other answers are saved."],
        quiz_missing: ["Could not submit",
          "This quiz could not be found for grading. Reload the page and try again. Your answers are saved."],
        payload_rejected: ["A code answer is too long",
          "A code answer exceeded the 5000 character limit. Shorten it, then press Submit again. Your answers are saved."],
        rate_limited: ["Too many grading requests",
          "Too many grading requests in a short time. Wait a few seconds, then press Submit again. Your answers are saved."],
        unauthorized: ["Your session expired",
          "Your sign-in has expired, so the grader could not run. Sign in again and press Submit. Your answers are saved."],
        unavailable: ["Grading is briefly unavailable",
          "Your answers are saved on this device. Press Submit again in a moment and they will be graded."]
      };
      const picked = judgeDown ? JUDGE_MESSAGES[reason] : null;
      const title = picked ? picked[0] : "Could not submit";
      const body = picked ? picked[1] : "Unable to submit quiz right now. Your progress is still saved.";
      if (typeof showInfoModal === "function") {
        try { showInfoModal(title, body); } catch (e) {}
      } else if (typeof showProfileAlert === "function") {
        try { showProfileAlert(title, body); } catch (e) {}
      } else {
        try { alert(title + "\n\n" + body); } catch (e) {}
      }
      elements.submitBtn.textContent = "Submit Quiz";
      elements.submitBtn.disabled = false;
      elements.submitBtn.classList.remove("opacity-60", "cursor-not-allowed");
      state.submitting = false;
    }
  }

  async function fetchQuizById(quizId, source) {
    const { data, error } = await window.supabase
      .from("quizzes")
      .select("*")
      .eq("id", quizId)
      .maybeSingle();
    if (error) {
      console.error("fetchQuizById error:", error);
      return null;
    }
    if (!data) {
      return null;
    }

    const quiz = normalizeQuizDocument(data.id, data, source);
    return quiz.questions.length > 0 ? quiz : null;
  }

  function escHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatAttemptDate(value) {
    if (!value) {
      return "Unknown date";
    }

    let dateValue = null;
    if (typeof value.toDate === "function") {
      dateValue = value.toDate();
    } else {
      dateValue = new Date(value);
    }

    if (!(dateValue instanceof Date) || Number.isNaN(dateValue.getTime())) {
      return "Unknown date";
    }

    return dateValue.toLocaleString([], {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function looksLikeEmail(value) {
    return /@/.test(String(value || "").trim());
  }

  function deriveNameFromEmail(value) {
    const email = String(value || "").trim();
    if (!looksLikeEmail(email)) {
      return "";
    }

    const local = (email.split("@")[0] || "").trim();
    if (!local) {
      return "";
    }

    return local
      .replace(/[._-]+/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map(function (part) {
        return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
      })
      .join(" ")
      .trim();
  }

  function cleanAuthorName(value) {
    const name = String(value || "").trim();
    if (!name) {
      return "";
    }
    // Treat email-looking values as non-display names.
    if (looksLikeEmail(name)) {
      return "";
    }
    return name;
  }

  function buildGradeBadge(percent, status) {
    // An attempt is always graded now. percent can still be null when every
    // question was excluded from the total (e.g. the judge never scored them).
    if (percent == null) {
      return { label: "Not scored", className: "pending" };
    }

    if (isPass(Number(percent))) {
      return { label: percent + "% • Passed", className: "pass" };
    }

    return { label: percent + "% • Needs Work", className: "fail" };
  }

  function renderPastAttempts(items, append) {
    if (!elements.pastResultsList || !elements.pastResultsCount) {
      return;
    }

    // Reveal the results container when rendering so the loading state appears first
    try { elements.pastResultsList.classList.remove('hidden'); } catch (e) {}

    // If we have a filtered master list, show its total count; otherwise show current items
    var totalCount = (state.pastResultsFiltered && state.pastResultsFiltered.length) || items.length || 0;
    elements.pastResultsCount.textContent = totalCount + " records";

    if (!items.length) {
      elements.pastResultsList.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<i class='fa-regular fa-clock' aria-hidden='true'></i>"
        + "<p class='text-sm text-slate-500'>No past quiz attempts yet.</p>"
        + "</div>";
      return;
    }

    const html = items.map(function (attempt, idx) {
      const badge = buildGradeBadge(attempt.percent, attempt.status);
      // No "manual grading" wording: nothing waits on a human. A zero total means
      // every question was excluded, so the attempt simply has no score.
      const scoreLabel = attempt.autoGradablePoints > 0
        ? (attempt.earnedPoints + "/" + attempt.autoGradablePoints)
        : "Not scored";
      var isUngraded = typeof attempt.percent !== "number" || attempt.percent == null;
      var passed = !isUngraded && isPass(Number(attempt.percent));
      var rowIcon = isUngraded ? "fa-circle-question" : (passed ? "fa-circle-check" : "fa-rotate-right");
      var subBits = [formatAttemptDate(attempt.submittedAt)];
      if (attempt.totalQuestions != null) {
        subBits.push(attempt.totalQuestions + (Number(attempt.totalQuestions) === 1 ? " Question" : " Questions"));
      }
      if (attempt.durationSeconds) {
        var durMin = Math.round(attempt.durationSeconds / 60);
        if (durMin >= 1) {
          subBits.push(durMin + (durMin === 1 ? " Min" : " Mins"));
        }
      }

      return ""
        + "<article class='result-item' data-idx='" + idx + "'>"
        + "<div class='result-ic " + escHtml(badge.className) + "' aria-hidden='true'><i class='fa-solid " + rowIcon + "'></i></div>"
        + "<div class='result-main'>"
        + "<h4>" + escHtml(attempt.quizTitle || "Untitled Quiz") + "</h4>"
        + "<p>" + escHtml(subBits.join(" • ")) + "</p>"
        + "</div>"
        + "<div class='result-meta'><span class='grade-chip " + escHtml(badge.className) + "'>" + escHtml(badge.label) + "</span></div>"
        + "<div class='result-details' aria-hidden='true'>"
        + "<p>Score: " + escHtml(scoreLabel) + "</p>"
        + (attempt.studentNote ? "<p>Note: " + escHtml(attempt.studentNote) + "</p>" : "")
        + "</div>"
        + "</article>";
    }).join("");

    if (append) {
      elements.pastResultsList.insertAdjacentHTML('beforeend', html);
    } else {
      elements.pastResultsList.innerHTML = html;
    }

    try { if (typeof window.__syncHubStats === 'function') window.__syncHubStats(); } catch (e) {}

    // Wire expand interaction without replacing nodes (avoids visual stutter)
    const articles = elements.pastResultsList.querySelectorAll('.result-item');
    articles.forEach(function (art) {
      if (art.dataset.expandBound === '1') {
        return;
      }
      art.dataset.expandBound = '1';
      art.addEventListener('click', function () {
        const details = art.querySelector('.result-details');
        if (!details) return;
        const open = details.classList.toggle('open');
        art.classList.toggle('open', open);
        details.setAttribute('aria-hidden', open ? 'false' : 'true');
      });
    });
  }

  async function enrichAttemptAuthors(attempts) {
    if (!Array.isArray(attempts) || !attempts.length) {
      return;
    }

    const needsAuthor = attempts.filter(function (attempt) {
      return !String(attempt.quizAuthorName || attempt.quizAuthorEmail || '').trim() && String(attempt.quizId || '').trim();
    });
    if (!needsAuthor.length) {
      return;
    }

    const quizIds = Array.from(new Set(needsAuthor.map(function (attempt) {
      return String(attempt.quizId || '').trim();
    }).filter(Boolean)));

    const { data: quizRows, error } = await window.supabase
      .from("quizzes")
      .select("id, createdBy, createdByEmail, createdByName")
      .in("id", quizIds);
    if (error) {
      console.warn("enrichAttemptAuthors lookup failed:", error);
      return;
    }

    const metaById = {};
    (quizRows || []).forEach(function (row) {
      metaById[row.id] = row;
    });

    attempts.forEach(function (attempt) {
      if (String(attempt.quizAuthorName || attempt.quizAuthorEmail || '').trim()) {
        return;
      }
      const meta = metaById[String(attempt.quizId || '').trim()];
      if (!meta) {
        return;
      }
      attempt.quizAuthorUid = String(meta.createdBy || '');
      attempt.quizAuthorEmail = String(meta.createdByEmail || '');
      attempt.quizAuthorName =
        cleanAuthorName(meta.createdByName)
        || deriveNameFromEmail(meta.createdByEmail)
        || '';
    });
  }

  async function fetchPastAttemptsForUser(user) {
    if (!user) {
      return [];
    }

    let query = window.supabase
      .from("quiz_attempts")
      .select("*")
      .limit(200);

    // Match attempts by user id, or by email for rows written before the
    // student's account existed.
    if (user.email) {
      query = query.or(`user_id.eq.${user.id},userEmail.eq.${user.email}`);
    } else {
      query = query.eq("user_id", user.id);
    }

    const { data: rows, error } = await query;
    if (error) {
      console.warn("fetchPastAttemptsForUser query failed:", error);
      return [];
    }

    const attempts = (rows || []).map(function (row) {
      const data = Object.assign({}, row);
      data._attemptId = row.id;
      // Legacy pending_review rows are finished, graded attempts now.
      data.status = normalizeAttemptStatus(data.status);
      // Teacher review columns keep the attempt current; fall back to the
      // base finished_at column for legacy rows.
      if (!data.submittedAt && data.finished_at) {
        data.submittedAt = data.finished_at;
      }
      if (!data.startedAt && data.started_at) {
        data.startedAt = data.started_at;
      }
      return data;
    });

    await enrichAttemptAuthors(attempts);

    attempts.sort(function (a, b) {
      const aMs = getTimeMs(a.submittedAt) || 0;
      const bMs = getTimeMs(b.submittedAt) || 0;
      return bMs - aMs;
    });

    // return up to 200 latest to allow client-side filtering/pagination
    return attempts.slice(0, 200);
  }

  async function loadEntryStateData() {
    setView("loading");
    showJoinFeedback("", "neutral");
    try {
      // ensure we have a user (use Supabase session)
      if (!state.user && typeof window.supabase !== 'undefined') {
        const { data: { session } } = await window.supabase.auth.getSession();
        state.user = session && session.user ? session.user : state.user;
      }
      const attempts = await fetchPastAttemptsForUser(state.user);
      // Keep master list for filtering
      state.pastAttemptsAll = attempts || [];
      state.pastResultsPage = 0;
      // allow pagesize override from pages that include window.__PAST_RESULTS_PAGE_SIZE
      state.pastResultsPageSize = window.__PAST_RESULTS_PAGE_SIZE || 5;
      applyPastResultsFilters();
    } catch (error) {
      console.warn("Unable to load past quiz attempts:", error);
      renderPastAttempts([]);
    }
    setView("join");
    setElementText(elements.quizTitle, "");
    setElementText(elements.quizSubtitle, "");
  }

  async function refreshPastAttemptsInBackground() {
    if (!state.user || state.currentQuiz || state.refreshingPastAttempts) {
      return;
    }

    state.refreshingPastAttempts = true;
    try {
      const attempts = await fetchPastAttemptsForUser(state.user);
      state.pastAttemptsAll = attempts || [];
      applyPastResultsFilters();
    } catch (error) {
      console.warn("Background past attempts refresh failed:", error);
    } finally {
      state.refreshingPastAttempts = false;
    }
  }

  function startPastAttemptsAutoRefresh() {
    if (state.pastAttemptsRefreshTimer) {
      clearInterval(state.pastAttemptsRefreshTimer);
      state.pastAttemptsRefreshTimer = null;
    }

    // Keep student records synchronized with teacher manual grading updates.
    state.pastAttemptsRefreshTimer = setInterval(function () {
      refreshPastAttemptsInBackground();
    }, 15000);

    window.addEventListener("focus", refreshPastAttemptsInBackground);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        refreshPastAttemptsInBackground();
      }
    });
  }

  function showToast(message, timeout) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    container.appendChild(el);
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { try { container.removeChild(el); } catch(e){} }, 300); }, timeout || 2600);
  }

  // Simple debounce helper
  function debounce(fn, wait) {
    var t = null;
    return function () {
      var args = arguments;
      var ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, wait || 250);
    };
  }


  function applyPastResultsFilters() {
    if (!Array.isArray(state.pastAttemptsAll)) state.pastAttemptsAll = [];
    const searchRaw = (document.getElementById('resultsSearch') && document.getElementById('resultsSearch').value || '').trim();
    const search = searchRaw.toLowerCase();
    const status = document.getElementById('resultsStatus') ? document.getElementById('resultsStatus').value : '';
    const sort = document.getElementById('resultsSort') ? document.getElementById('resultsSort').value : 'date_desc';
    // date filters removed: ignore resultsFrom/resultsTo

    let items = state.pastAttemptsAll.slice();

    if (search) {
      // Tokenize search: support quoted phrases and multiple tokens (AND semantics)
      const tokens = (searchRaw.match(/"[^"]+"|\S+/g) || []).map(function (t) { return t.replace(/^"|"$/g, '').toLowerCase(); });
      items = items.filter(function (it) {
        const hay = [it.quizTitle || '', (it.source && it.source.className) || '', (it.studentName || ''), (it.studentNote || ''), (it.quizId || '')].join(' ').toLowerCase();
        return tokens.every(function (tok) { return hay.indexOf(tok) !== -1; });
      });
    }

    if (status) {
      items = items.filter(function (it) { return (it.status || '') === status; });
    }

    // no date filtering

    // sorting
    items.sort(function (a, b) {
      if (sort === 'date_desc') {
        const aMs = a.submittedAt && typeof a.submittedAt.toMillis === 'function' ? a.submittedAt.toMillis() : 0;
        const bMs = b.submittedAt && typeof b.submittedAt.toMillis === 'function' ? b.submittedAt.toMillis() : 0;
        return bMs - aMs;
      }
      if (sort === 'date_asc') {
        const aMs = a.submittedAt && typeof a.submittedAt.toMillis === 'function' ? a.submittedAt.toMillis() : 0;
        const bMs = b.submittedAt && typeof b.submittedAt.toMillis === 'function' ? b.submittedAt.toMillis() : 0;
        return aMs - bMs;
      }
      if (sort === 'score_desc') {
        return (b.percent || 0) - (a.percent || 0);
      }
      if (sort === 'score_asc') {
        return (a.percent || 0) - (b.percent || 0);
      }
      if (sort === 'title_asc') {
        return String(a.quizTitle || '').localeCompare(String(b.quizTitle || ''));
      }
      return 0;
    });

    // save filtered list and render page slice
    state.pastResultsFiltered = items;
    state.pastResultsPage = 0;
    renderPastAttemptsPage();
  }

  function renderPastAttemptsPage() {
    const pageSize = state.pastResultsPageSize || 6;
    const page = state.pastResultsPage || 0;
    const filteredAll = state.pastResultsFiltered || [];
    const start = page * pageSize;
    const end = (page + 1) * pageSize;
    const items = filteredAll.slice(start, end);
    // append when page > 0
    renderPastAttempts(items, page > 0);
    // show/hide load more
    const more = filteredAll.length > end;
    const loadBtn = document.getElementById('loadMoreResultsBtn');
    if (loadBtn) {
      if (more) {
        loadBtn.classList.remove('hidden');
        loadBtn.textContent = 'Show more';
      } else {
        // hide on preview page when no more results
        loadBtn.classList.add('hidden');
      }
    }
  }

  // wire UI controls for past results (works regardless of DOMContentLoaded state)
  function wirePastResultsControls() {
    try {
      var search = document.getElementById('resultsSearch');
      var status = document.getElementById('resultsStatus');
      var sort = document.getElementById('resultsSort');
      // date inputs removed from records UI
      var clearBtn = document.getElementById('clearFiltersBtn');
      var loadMore = document.getElementById('loadMoreResultsBtn');

      if (search) {
        var debouncedSearch = debounce(function () { state.pastResultsPage = 0; applyPastResultsFilters(); }, 220);
        search.addEventListener('input', debouncedSearch);
      }
      if (status) status.addEventListener('change', function () { applyPastResultsFilters(); });
      if (sort) sort.addEventListener('change', function () { applyPastResultsFilters(); });
      if (clearBtn) clearBtn.addEventListener('click', function () { if (search) search.value=''; if (status) status.value=''; if (sort) sort.value='date_desc'; applyPastResultsFilters(); showToast('Filters cleared'); });
      if (loadMore) loadMore.addEventListener('click', function () {
        // On preview page this redirects to full records page; on records page it will load more
        var isRecordsPage = window.location.pathname && window.location.pathname.indexOf('pastResults.html') !== -1;
        if (!isRecordsPage) {
          try { window.location.href = 'pastResults.html'; return; } catch (e) { showToast('Unable to open records page'); }
        }
        // else trigger client-side load more behavior
        var page = state.pastResultsPage || 0;
        var pageSizeLocal = state.pastResultsPageSize || 6;
        var filtered = state.pastResultsFiltered || [];
        var more = filtered.length > (page + 1) * pageSizeLocal;
        if (more) {
          state.pastResultsPage = page + 1;
          renderPastAttemptsPage();
        } else if (page > 0) {
          state.pastResultsPage = 0;
          elements.pastResultsList.innerHTML = '';
          renderPastAttemptsPage();
          showToast('Collapsed results');
        }
      });
    } catch (e) {
      console.warn('Unable to wire past results controls:', e);
    }
  }

  // ensure wiring runs now, or after DOM ready if not yet available
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wirePastResultsControls);
  } else {
    wirePastResultsControls();
  }

  function setQuizStartedHeader(quiz) {
    const sourceInfo = quiz.source && quiz.source.className ? ("Class: " + quiz.source.className) : "Direct invite";
    const dueAtMs = getQuizDueAtMs(quiz, quiz && quiz.source ? quiz.source : null);
    const dueLabel = formatDueLabelFromMs(dueAtMs);
    const deadlineInfo = dueAtMs != null ? ("Deadline: " + dueLabel) : "No deadline";
    setElementText(elements.quizTitle, quiz.title);
    setElementText(elements.quizSubtitle, (quiz.description || sourceInfo) + " • " + quiz.questions.length + " questions • " + deadlineInfo);
  }

  function beginQuizSession(quiz, gateResult) {
    state.currentQuiz = quiz;
    state.currentQuestionIndex = 0;
    state.answers = {};
    state.startedAtMs = Date.now();
    state.submitting = false;
    state.sessionRowId = null;

    // The start gate (deadline + attempts) re-checked on Start click may
    // carry a resume row; honor it so a resumable run keeps its session.
    if (gateResult && gateResult.resumeRow && gateResult.resumeRow.id) {
      state.pendingResumeRowId = gateResult.resumeRow.id;
    }

    const hasDraft = loadDraftFromStorage();
    if (!hasDraft) {
      saveDraftToStorage();
    }
    if (!state.sessionRowId && state.pendingResumeRowId) {
      state.sessionRowId = state.pendingResumeRowId;
    }
    state.pendingResumeRowId = null;

    if (state.sessionRowId) {
      // Resumed run: keep heartbeating the existing session row.
      startHeartbeatLoop();
      scheduleSessionHeartbeat();
    } else {
      // Fresh run: record the session server-side (fire-and-forget).
      insertSessionRow(quiz).then(function (rowId) {
        if (rowId && state.currentQuiz && state.currentQuiz.id === quiz.id && !state.submitting) {
          state.sessionRowId = rowId;
          try { saveDraftToStorage(); } catch (e) {}
          startHeartbeatLoop();
          scheduleSessionHeartbeat();
        }
      });
    }

    setQuizStartedHeader(quiz);
    buildNavigator();
    renderCurrentQuestion();

    if (elements && elements.submitBtn) {
      elements.submitBtn.textContent = "Submit Quiz";
      elements.submitBtn.disabled = false;
      elements.submitBtn.classList.remove("opacity-60", "cursor-not-allowed");
    }

    setView("quiz");
  }

  function applyQuiz(quiz, opts) {
    try {
      if (window.__QUIZ_TAKE_MODE && window.__QUIZ_TAKE_HOOKS && typeof window.__QUIZ_TAKE_HOOKS.prepareStart === "function") {
        window.__QUIZ_TAKE_HOOKS.prepareStart(quiz, function (gateResult) {
          beginQuizSession(quiz, gateResult);
        }, opts || {});
      } else {
        beginQuizSession(quiz);
      }

      console.log("applyQuiz: quiz applied", quiz && quiz.id);
    } catch (err) {
      console.error("applyQuiz failed:", err);
      showError("Unable to display quiz. See console for details.");
    }
  }

  function leaveQuiz() {
    state.currentQuiz = null;
    state.currentQuestionIndex = 0;
    state.answers = {};
    state.submitting = false;
    state.sessionRowId = null;
    state.pendingResumeRowId = null;
    state.authoritativeScores = null;
    state.judgeUnavailable = false;
    state.liveJudgeSummary = {};
    stopHeartbeatLoop();
    setView("join");
    setElementText(elements.quizTitle, "Student Quiz Hub");
    setElementText(elements.quizSubtitle, "Join with code or invite link to begin.");
  }

  

  async function joinUsingQuizId(quizId) {
    if (!quizId) {
      notifyJoinFailure("Invite link is missing quiz ID.");
      return;
    }

    setJoinLoading(true, "Opening invite link…");
    try {
      const quiz = await fetchQuizById(quizId, { kind: "direct" });
      if (!quiz) {
        notifyJoinFailure("Quiz not found or no questions yet.");
        return;
      }

      // Take page (?quiz=<id>): show the ready screen FIRST with availability
      // + attempts info. Deadline/attempts are enforced only when the student
      // clicks Start there — no popup on page open.
      if (window.__QUIZ_TAKE_MODE) {
        state.pendingTakeQuiz = quiz;
        applyQuiz(quiz);
        showJoinFeedback("Quiz loaded. Review the details, then click Start quiz when you are ready.", "success");
        return;
      }

      // Hub deep link (studentQuiz.html?quiz=<id>): never gate here either.
      // Hand off to the take page, which shows the ready screen and only then
      // decides on a Start click — so a used-up quiz is never a dead modal on
      // the hub, and one code path owns the attempt rule.
      {
        const params = new URLSearchParams();
        params.set("quiz", String(quizId));
        window.location.href = "quiz-take.html?" + params.toString();
        return;
      }
    } catch (error) {
      console.error("Error joining with quiz id:", error);
      notifyJoinFailure("Unable to open invite link.");
    } finally {
      setJoinLoading(false);
    }
  }

  function parseLink(value) {
    const raw = String(value || "").trim();
    if (!raw) {
      return null;
    }

    try {
      const url = new URL(raw);
      const params = url.searchParams;

      const code = params.get("code");
      if (code) {
        return { mode: "code", code: code };
      }

      const quizId = params.get("quiz") || params.get("quizId");
      if (quizId) {
        return { mode: "direct", quizId: quizId };
      }

      return null;
    } catch (error) {
      return { mode: "code", code: raw };
    }
  }

  async function joinUsingLink(rawLink) {
    if (state.joinLoading) {
      return;
    }

    state.lastJoinPopupKey = "";
    setJoinLoading(true, "Opening invite link…");
    const parsed = parseLink(rawLink);
    if (!parsed) {
      notifyJoinFailure("Please paste a valid invite link.");
      setJoinLoading(false);
      return;
    }

    if (parsed.mode === "code") {
      // Code links are no longer supported: quizzes open by id now.
      setJoinLoading(false);
      notifyJoinFailure("This invite link uses an old join code. Open the quiz from your Quiz page.");
      return;
    }

    if (!parsed.quizId) {
      notifyJoinFailure("Invite link is missing quiz ID.");
      setJoinLoading(false);
      return;
    }

    try {
      await joinUsingQuizId(parsed.quizId);
    } catch (error) {
      console.error("Error joining with link:", error);
      notifyJoinFailure("Unable to open invite link.");
    } finally {
      setJoinLoading(false);
    }
  }

  function attachEvents() {
    if (elements.retryLoadBtn) {
      elements.retryLoadBtn.addEventListener("click", function () {
        loadEntryStateData().catch(function (error) {
          showError(error.message || "Unable to refresh quiz module.");
        });
      });
    }

    // Reload button removed from UI; skipping its event attachment


    if (elements.joinWithLinkBtn) {
      elements.joinWithLinkBtn.addEventListener("click", function () {
        joinUsingLink(elements.quizLinkInput ? elements.quizLinkInput.value : "");
      });
    }

    if (elements.leaveQuizBtn) {
      elements.leaveQuizBtn.addEventListener("click", function () {
        leaveQuiz();
        loadEntryStateData().catch(function () {
          showJoinFeedback("Back to join panel.", "neutral");
        });
      });
    }

    if (elements.prevBtn) {
      elements.prevBtn.addEventListener("click", function () {
        if (state.currentQuestionIndex > 0) {
          state.currentQuestionIndex -= 1;
          renderCurrentQuestion();
          try { saveDraftToStorage(); } catch(e) {}
        }
      });
    }

    if (elements.nextBtn) {
      elements.nextBtn.addEventListener("click", function () {
        if (!state.currentQuiz) {
          return;
        }

        const total = state.currentQuiz.questions.length;
        if (state.currentQuestionIndex < total - 1) {
          state.currentQuestionIndex += 1;
          renderCurrentQuestion();
          try { saveDraftToStorage(); } catch(e) {}
        }
      });
    }

    // Save button replaced by autosave indicator; manual save removed.

    if (elements.submitBtn) {
      elements.submitBtn.addEventListener("click", function () {
        if (!state.currentQuiz) {
          return;
        }

        const unanswered = state.currentQuiz.questions.length - getAnsweredCount();
        // show a nicer confirmation modal before submitting
        try {
          showSubmitConfirmModal(unanswered, function () { submitQuiz(); });
        } catch (e) {
          // fallback to direct submit
          submitQuiz();
        }
      });
    }

    // Intercept the take-page Back link so leaving mid-quiz asks first.
    try {
      var backLinks = document.querySelectorAll(".cockpit-back");
      backLinks.forEach(function (anchor) {
        if (!anchor || anchor.dataset.exitBound === "1") return;
        anchor.dataset.exitBound = "1";
        anchor.addEventListener("click", function (event) {
          if (window.__QUIZ_TAKE_MODE && state.currentQuiz && !state.submitting) {
            event.preventDefault();
            requestExitQuiz();
          }
        });
      });
    } catch (e) {}

    window.addEventListener("beforeunload", function (event) {
      if (state.pastAttemptsRefreshTimer) {
        clearInterval(state.pastAttemptsRefreshTimer);
        state.pastAttemptsRefreshTimer = null;
      }
      stopHeartbeatLoop();
      if (state.currentQuiz && !state.submitting) {
        saveDraftToStorage();
        // Browsers only allow their generic leave-page prompt here (custom
        // modals are impossible in beforeunload); still better than silence.
        if (window.__QUIZ_TAKE_MODE) {
          event.preventDefault();
          event.returnValue = "";
        }
      }
    });
  }

  function readPreFilledInviteFromQuery() {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");

    // The code branch was removed: quizzes are opened by id now. A stale ?code=
    // link simply falls through to the id/quiz routes below.
    if (invite && elements.quizLinkInput) {
      elements.quizLinkInput.value = invite;
      return { type: "link", value: invite };
    }

    const quizId = params.get("quiz") || params.get("quizId");
    if (quizId) {
      return { type: "quiz", value: quizId };
    }

    return null;
  }

  async function initializeForAuthenticatedUser(user) {
    // Supabase session users expose `.id`; Firebase used `.uid`. Normalize
    // once at the boundary so every downstream reference works.
    state.user = user
      ? { uid: user.uid || user.id, id: user.id || user.uid, email: user.email || "" }
      : user;

    const { data: profile, error: profileError } = await window.supabase
      .from("user_profiles")
      .select("*")
      .eq("id", user.id || user.uid)
      .maybeSingle();

    if (profileError || !profile) {
      throw new Error("User profile not found.");
    }

    const userData = profile;
    const role = String(userData.role || "student").trim().toLowerCase();
    const activeWorkspace = (window.AssemblyLabWorkspace && typeof window.AssemblyLabWorkspace.getActive === "function")
      ? window.AssemblyLabWorkspace.getActive(role)
      : String(localStorage.getItem("assemblyLabActiveWorkspace") || "student").trim().toLowerCase();
    const isApprovedTeacher = (role === "professor" || role === "teacher") && userData.approved !== false;
    const teacherPreview = isTeacherPreview();

    // Preview as student: a teacher stays on the take page (no workspace
    // switch, no class join) to try drafts.
    if (activeWorkspace === "professor" && isApprovedTeacher && !teacherPreview) {
      window.location.href = "professor-dashboard.html";
      return;
    }

    if (!teacherPreview && role !== "student" && role !== "teacher_pending" && role !== "guest" && !isApprovedTeacher) {
      window.location.href = "/";
      return;
    }

    state.userData = userData;
    if (teacherPreview) showTeacherPreviewBanner();
    updateStudentIdentity(userData, user);
    await loadEntryStateData();
    if (!teacherPreview) startPastAttemptsAutoRefresh();
    try {
      if (typeof window.__refreshSessionBanner === "function") {
        window.__refreshSessionBanner();
      }
    } catch (e) {}

    const prefilled = readPreFilledInviteFromQuery();
    if (prefilled) {
      if (prefilled.type === "quiz") {
        await joinUsingQuizId(prefilled.value);
      } else {
        await joinUsingLink(prefilled.value);
      }
    }

    // Floating FAB removed; no click handler or resize listeners required.
  }

  function initialize() {
    try {
      if (typeof lucide !== 'undefined' && lucide && typeof lucide.createIcons === 'function') {
        lucide.createIcons();
      }
    } catch (e) {
      console.warn('lucide not available:', e);
    }
    attachEvents();
    // Uniform skeleton + 60s cache .  instant feel like lesson/class
    try { quizInjectSkeleton(); } catch (e) {}
    try {
      const cached = quizRestoreCache();
      if (cached && cached.pastResultsHtml && elements.pastResultsList) {
        elements.pastResultsList.innerHTML = cached.pastResultsHtml;
        if (elements.pastResultsCount) elements.pastResultsCount.textContent = cached.pastResultsCount || '';
      }
    } catch (e) {}
    // Auto-save past results to cache when rendered (uniform 60s)
    try {
      const quizCacheObs = new MutationObserver(() => {
        try {
          const html = elements.pastResultsList ? elements.pastResultsList.innerHTML : '';
          const count = elements.pastResultsCount ? elements.pastResultsCount.textContent : '';
          if (html && html.trim() && !html.includes('skel-')) quizSaveCache({ pastResultsHtml: html, pastResultsCount: count });
        } catch (ex) {}
      });
      if (elements.pastResultsList) quizCacheObs.observe(elements.pastResultsList, { childList: true, subtree: true, characterData: true });
      if (elements.pastResultsCount) quizCacheObs.observe(elements.pastResultsCount, { childList: true, characterData: true });
    } catch (e) {}

    if (!window.supabase) {
      showError("Unable to connect. Please refresh the page.");
      return;
    }

    window.supabase.auth.getSession().then(function (result) {
      const session = result.data && result.data.session;
      const user = session && session.user;
      if (!user) {
        window.location.href = "login.html";
        return;
      }

      return initializeForAuthenticatedUser(user)
        .catch(function (error) {
          console.error("Student quiz initialization error:", error);
          showError(error.message || "Unable to initialize the student quiz module.");
        });
    });
  }

  // Expose a minimal API so a separate focus-mode page can integrate
  // without duplicating the quiz logic. This intentionally exposes
  // readonly accessors and a few actions used by the focus page.
  // resolveStartGate: the single deadline + attempts check used by the
  // quiz-take Start button (kept beside checkStartPermission so both stay
  // in sync). notifyStartBlocked: modal-only failure for Start clicks —
  // no toast, no hub writes, safe to call from the take page.
  function resolveStartGate(quiz) {
    const live = (quiz && quiz.id && state.pendingTakeQuiz && state.pendingTakeQuiz.id === quiz.id)
      ? state.pendingTakeQuiz
      : (quiz || state.pendingTakeQuiz || state.currentQuiz);
    const gate = evaluateQuizAvailability(live, (live && live.source) || {});
    if (!gate.ok) return Promise.resolve({ allowed: false, reason: gate.reason });
    return checkStartPermission(live).then(function (perm) {
      if (!perm.allowed) return { allowed: false, reason: perm.reason, resumeRow: perm.resumeRow, resume: perm.resume };
      return { allowed: true, resumeRow: perm.resumeRow, resume: perm.resume };
    });
  }
  function notifyStartBlocked(reason) {
    const msg = String(reason || "You cannot start this quiz right now.");
    // Re-enable the take-page Start button if it was disabled for the check.
    try {
      const btn = document.getElementById("takeStartBtn");
      if (btn) btn.disabled = false;
    } catch (e) {}
    showJoinErrorModal(msg, { keepOnPage: true });
  }
  window.StudentQuiz = {
    getState: function () { return state; },
    submit: submitQuiz,
    applyQuiz: applyQuiz,
    leaveQuiz: leaveQuiz,
    saveDraft: saveDraftToStorage,
    joinUsingLink: joinUsingLink,
    requestExitQuiz: requestExitQuiz,
    checkStartPermission: checkStartPermission,
    resolveStartGate: resolveStartGate,
    getAttemptInfo: getAttemptInfo,
    notifyStartBlocked: notifyStartBlocked,
    joinFailed: joinFailed,
    finalizeSession: finalizeSessionRow,
    listActiveSessions: listActiveSessions,
    goToQuestion: function (index) {
      if (!state.currentQuiz || !state.currentQuiz.questions.length) return;
      var i = Math.max(0, Math.min(Number(index) || 0, state.currentQuiz.questions.length - 1));
      state.currentQuestionIndex = i;
      renderCurrentQuestion();
    }
  };

  initialize();
})();
