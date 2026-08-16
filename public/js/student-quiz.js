(function () {
  const state = {
    user: null,
    userData: null,
    assignedQuizItems: [],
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
    quizCodeInput: document.getElementById("quizCodeInput"),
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

    const initials = (displayName || "U")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (part) { return part.charAt(0).toUpperCase(); })
      .join("") || "U";

    if (el.tagName === "IMG") {
      el.src = avatarUrl;
      el.alt = displayName + " avatar";
      return;
    }

    el.style.backgroundImage = "url('" + avatarUrl + "')";
    el.style.backgroundSize = "cover";
    el.style.backgroundPosition = "center";
    el.textContent = initials;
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
      + "<span id='joinLoadingText' class='join-loading-text'>Joining quiz...</span>"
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

    const closeModal = function () {
      modal.style.display = "none";
      modal.setAttribute("aria-hidden", "true");
      modal.classList.add("hidden");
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

  function showJoinErrorModal(reasonText) {
    const modal = ensureJoinErrorModal();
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
    const encodedName = encodeURIComponent(displayName);
    const avatarUrl = "https://ui-avatars.com/api/?name=" + encodedName + "&background=4f46e5&color=fff";

    setElementText(elements.studentNameChip, displayName);
    setAvatarElement(elements.studentAvatar, displayName, avatarUrl);
  }

  function inferQuestionType(rawQuestion) {
    const declaredType = String(rawQuestion.type || rawQuestion.questionType || "").toLowerCase();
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
      mode: String(rawRule.mode || (type === "multiple-choice" ? "exact" : "manual")).toLowerCase(),
      passThreshold: Math.max(0, Math.min(100, Number(rawRule.passThreshold || 70) || 70)),
      keywords: Array.isArray(rawRule.keywords)
        ? rawRule.keywords.map(function (item) { return String(item || "").trim().toLowerCase(); }).filter(Boolean)
        : []
    };

    return {
      id: String(rawQuestion.id || rawQuestion.questionId || ("q" + (index + 1))),
      type: type,
      prompt: String(rawQuestion.prompt || rawQuestion.question || rawQuestion.text || ("Question " + (index + 1))),
      points: Math.max(1, Number(rawQuestion.points || rawQuestion.weight || 1) || 1),
      options: options,
      code: String(rawQuestion.code || rawQuestion.codeSnippet || rawQuestion.snippet || ""),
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

  async function ensureSourceDueAtMs(source) {
    if (!source) {
      return null;
    }

    const existing = getTimeMs(source.dueAtMs);
    if (existing != null) {
      return existing;
    }

    const classPath = String(source.classPath || "").trim();
    const assignmentId = String(source.assignmentId || "").trim();
    if (!classPath || !assignmentId) {
      return null;
    }

    try {
      const assignmentDoc = await db.doc(classPath).collection("assignments").doc(assignmentId).get();
      if (!assignmentDoc.exists) {
        return null;
      }

      const assignmentData = assignmentDoc.data() || {};
      const dueAtMs = getDueAtMsFromData(assignmentData);
      if (dueAtMs != null) {
        source.dueAtMs = dueAtMs;
      }
      return dueAtMs;
    } catch (error) {
      return null;
    }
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
      source: source || { kind: "global" }
    };
  }

  function getStorageKey() {
    if (!state.user || !state.currentQuiz) {
      return "studentQuizDraft";
    }
    return "studentQuizDraft_" + state.user.uid + "_" + state.currentQuiz.id;
  }

  function saveDraftToStorage() {
    if (!state.currentQuiz) {
      return;
    }

    const payload = {
      quizId: state.currentQuiz.id,
      answers: state.answers,
      startedAtMs: state.startedAtMs,
      currentQuestionIndex: state.currentQuestionIndex || 0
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
      setAutoSaveFeedback('Saving...', 'neutral');
      saveDraftToStorage();
      setAutoSaveFeedback('Saved', 'success');
    } catch (e) {
      console.warn('Auto-save failed', e);
      setAutoSaveFeedback('Save failed', 'error');
    }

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

    const usesTextAnswer = question.type === "short-answer" || question.type === "code-snippet";
    elements.shortAnswerWrap.classList.toggle("hidden", !usesTextAnswer);
    elements.choiceOptions.classList.toggle("hidden", usesTextAnswer);

    if (usesTextAnswer) {
      if (question.type === "code-snippet") {
        elements.shortAnswerInput.placeholder = "Type your answer based on the code snippet...";
      } else {
        elements.shortAnswerInput.placeholder = "Type your answer here...";
      }
      elements.shortAnswerInput.value = String(state.answers[question.id] || "");
      elements.shortAnswerInput.oninput = function () {
        setAnswerForQuestion(question, elements.shortAnswerInput.value);
      };
    } else {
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

  function hasScorableAnswer(question) {
    const mode = String((question.gradingRule && question.gradingRule.mode) || "manual").toLowerCase();
    if (mode === "manual") {
      return false;
    }

    if (question.type === "multiple-choice") {
      return question.correctIndex != null || Boolean(String(question.correctValue || "").trim());
    }

    return Boolean(String(question.correctValue || "").trim());
  }

  function getKeywordCoverage(answerText, keywords) {
    if (!keywords.length) {
      return 0;
    }

    const matched = keywords.reduce(function (count, keyword) {
      return answerText.includes(keyword) ? count + 1 : count;
    }, 0);

    return matched / keywords.length;
  }

  function scoreQuestion(question, answerValue) {
    if (answerValue == null || String(answerValue).trim() === "") {
      return null;
    }
    const maxPoints = Math.max(1, Number(question.points || 1) || 1);
    const mode = String((question.gradingRule && question.gradingRule.mode) || (question.type === "multiple-choice" ? "exact" : "manual")).toLowerCase();

    if (mode === "manual") {
      return null;
    }

    const expected = String(question.correctValue || "").trim().toLowerCase();
    const normalizedAnswer = String(answerValue).trim().toLowerCase();

    if (question.type === "multiple-choice") {
      if (question.correctIndex != null) {
        return Number(answerValue) === Number(question.correctIndex) ? maxPoints : 0;
      }

      if (!expected) {
        return 0;
      }

      if (question.options.length > 0 && /^\d+$/.test(normalizedAnswer)) {
        const selectedOption = question.options[Number(normalizedAnswer)];
        if (selectedOption) {
          const selectedText = String(selectedOption.text || "").trim().toLowerCase();
          const selectedValue = String(selectedOption.value || "").trim().toLowerCase();
          return (selectedText === expected || selectedValue === expected) ? maxPoints : 0;
        }
      }

      return normalizedAnswer === expected ? maxPoints : 0;
    }

    if (!expected) {
      return 0;
    }

    if (mode === "exact") {
      return normalizedAnswer === expected ? maxPoints : 0;
    }

    // Build keywords array (normalized)
    const keywords = question.gradingRule && Array.isArray(question.gradingRule.keywords)
      ? question.gradingRule.keywords.map(function (k) { return String(k || "").trim().toLowerCase(); }).filter(Boolean)
      : expected.split(",").map(function (item) { return item.trim().toLowerCase(); }).filter(Boolean);

    const passThreshold = Number(question.gradingRule && question.gradingRule.passThreshold) || 70;

    // regex mode: teacher provides a regex in gradingRule.regex
    if (mode === "regex") {
      try {
        const pattern = String((question.gradingRule && question.gradingRule.regex) || expected);
        const re = new RegExp(pattern, 'i');
        return re.test(String(answerValue)) ? maxPoints : 0;
      } catch (e) {
        return 0;
      }
    }

    // containsAll mode: all keywords must be present
    if (mode === "containsall") {
      if (!keywords.length) return 0;
      const all = keywords.every(function (kw) { return normalizedAnswer.indexOf(kw) !== -1; });
      return all ? maxPoints : 0;
    }

    // order mode: keywords must appear in the same order (partial credit allowed)
    if (mode === "order") {
      if (!keywords.length) return 0;
      let lastIdx = -1;
      let matched = 0;
      for (let i = 0; i < keywords.length; i++) {
        const kw = keywords[i];
        const idx = normalizedAnswer.indexOf(kw, lastIdx + 1);
        if (idx !== -1) {
          matched++;
          lastIdx = idx;
        } else {
          // continue to allow partial order matching
        }
      }
      const coverage = matched / keywords.length;
      if (coverage * 100 >= passThreshold) return maxPoints;
      const partialPoints = Math.round((maxPoints * coverage) * 100) / 100;
      return Math.max(0, Math.min(maxPoints, partialPoints));
    }

    // default keyword/partial handling
    const coverage = getKeywordCoverage(normalizedAnswer, keywords);

    if (mode === "keyword") {
      return coverage * 100 >= passThreshold ? maxPoints : 0;
    }

    if (mode === "partial") {
      const partialPoints = Math.round((maxPoints * coverage) * 100) / 100;
      return Math.max(0, Math.min(maxPoints, partialPoints));
    }

    return 0;
  }

  function calculateSubmissionResult() {
    const questions = state.currentQuiz.questions;

    const totalPoints = questions.reduce(function (sum, question) {
      return sum + question.points;
    }, 0);

    const autoGradablePoints = questions.reduce(function (sum, question) {
      if (!hasScorableAnswer(question)) {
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

    return {
      totalPoints: totalPoints,
      autoGradablePoints: autoGradablePoints,
      earnedPoints: earnedPoints,
      totalQuestions: questions.length,
      answeredCount: answeredCount,
      manualReviewCount: manualReviewCount,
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
        gradingRule: question.gradingRule || { mode: "manual" }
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
      // Launch confetti for passing scores (>=75%)
      try {
        var passed = false;
        if (result && typeof result.percent === 'number') {
          passed = result.percent >= 75;
        } else if (result && typeof result.earnedPoints === 'number' && typeof result.autoGradablePoints === 'number') {
          passed = (result.autoGradablePoints > 0) && ((result.earnedPoints / result.autoGradablePoints) * 100 >= 75);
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

  async function writeClassAttemptRecord(attemptId, submissionData) {
    const source = state.currentQuiz.source || {};
    if (!source.classPath) {
      return;
    }

    const classRef = db.doc(source.classPath);
    const summary = {
      attemptId: attemptId,
      quizId: submissionData.quizId,
      quizTitle: submissionData.quizTitle,
      quizAuthorUid: submissionData.quizAuthorUid || "",
      quizAuthorEmail: submissionData.quizAuthorEmail || "",
      quizAuthorName: submissionData.quizAuthorName || "",
      createdByName: submissionData.quizAuthorName || "",
      userId: submissionData.userId,
      userEmail: submissionData.userEmail,
      studentName: getDisplayName(state.userData || {}, state.user),
      submittedAt: firebase.firestore.FieldValue.serverTimestamp(),
      answeredCount: submissionData.answeredCount,
      totalQuestions: submissionData.totalQuestions,
      earnedPoints: submissionData.earnedPoints,
      autoGradablePoints: submissionData.autoGradablePoints,
      percent: submissionData.percent,
      status: submissionData.status,
      assignmentId: source.assignmentId || "",
      joinMethod: source.joinMethod || "direct"
    };

    await classRef.collection("attempts").doc(attemptId).set(summary, { merge: true });

    if (source.assignmentId) {
      await classRef
        .collection("assignments")
        .doc(source.assignmentId)
        .collection("attempts")
        .doc(attemptId)
        .set(summary, { merge: true });
    }
  }

  async function submitQuiz() {
    if (!state.currentQuiz || state.submitting) {
      return;
    }

    state.submitting = true;
    elements.submitBtn.disabled = true;
    elements.submitBtn.classList.add("opacity-60", "cursor-not-allowed");
    elements.submitBtn.textContent = "Submitting...";

    try {
      const result = calculateSubmissionResult();
      const durationSeconds = Math.max(1, Math.floor((Date.now() - state.startedAtMs) / 1000));
      const quizAuthorName =
        cleanAuthorName(state.currentQuiz.quizAuthorName)
        || deriveNameFromEmail(state.currentQuiz.quizAuthorEmail)
        || "";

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
        startedAt: firebase.firestore.Timestamp.fromMillis(state.startedAtMs),
        submittedAt: firebase.firestore.FieldValue.serverTimestamp(),
        durationSeconds: durationSeconds,
        totalQuestions: result.totalQuestions,
        answeredCount: result.answeredCount,
        totalPoints: result.totalPoints,
        autoGradablePoints: result.autoGradablePoints,
        earnedPoints: result.earnedPoints,
        percent: result.percent,
        status: result.manualReviewCount > 0 ? "pending_review" : "submitted",
        quizType: state.currentQuiz.type,
        source: state.currentQuiz.source || { kind: "global" }
      };

      const attemptRef = db.collection("quizAttempts").doc();
      await attemptRef.set(submissionData);
      await writeClassAttemptRecord(attemptRef.id, submissionData);
      clearDraftFromStorage();

      const message = submissionData.status === "pending_review"
        ? "Quiz submitted. Auto-score: " + result.earnedPoints + "/" + result.autoGradablePoints + (result.percent == null ? "" : " (" + result.percent + "%)") + ". Waiting for teacher review on manual items."
        : "Quiz submitted. Score: " + result.earnedPoints + "/" + result.autoGradablePoints + " (" + result.percent + "%).";

      // show result modal instead of alert
      showResultModal(result, message, function () {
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
      alert("Unable to submit quiz right now. Your progress is still saved.");
      elements.submitBtn.textContent = "Submit Quiz";
      elements.submitBtn.disabled = false;
      elements.submitBtn.classList.remove("opacity-60", "cursor-not-allowed");
      state.submitting = false;
    }
  }

  async function ensureStudentInClass(classPath) {
    if (!classPath) {
      return;
    }

    const classRef = db.doc(classPath);
    const studentRef = classRef.collection("students").doc(state.user.uid);
    await studentRef.set({
      name: getDisplayName(state.userData || {}, state.user),
      email: state.user.email || "",
      uid: state.user.uid,
      joinedViaQuiz: true,
      lastActiveAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
  }

  async function getAssignedQuizItemsForUser(user) {
    const classRefs = [];
    const byEmail = await db.collectionGroup("students").where("email", "==", user.email || "").get();

    byEmail.forEach(function (studentDoc) {
      const classRef = studentDoc.ref.parent.parent;
      if (classRef) {
        classRefs.push(classRef);
      }
    });

    const fieldPath = firebase.firestore.FieldPath.documentId();
    const byUid = await db.collectionGroup("students").where(fieldPath, "==", user.uid).get();

    byUid.forEach(function (studentDoc) {
      const classRef = studentDoc.ref.parent.parent;
      if (classRef) {
        classRefs.push(classRef);
      }
    });

    const uniqueClassRefs = [];
    const seenPaths = new Set();
    classRefs.forEach(function (ref) {
      if (!ref || seenPaths.has(ref.path)) {
        return;
      }
      seenPaths.add(ref.path);
      uniqueClassRefs.push(ref);
    });

    const assignmentGroups = await Promise.all(uniqueClassRefs.map(async function (classRef) {
      const classDoc = await classRef.get();
      const classData = classDoc.exists ? classDoc.data() : {};
      const className = classData.name || classData.code || "Class";
      const assignmentSnap = await classRef.collection("assignments").get();

      const items = [];
      assignmentSnap.forEach(function (assignmentDoc) {
        const assignmentData = assignmentDoc.data() || {};
        if (!assignmentData.quizId) {
          return;
        }

        items.push({
          quizId: String(assignmentData.quizId),
          source: {
            kind: "assignment",
            classPath: classRef.path,
            className: className,
            assignmentId: assignmentDoc.id,
            joinCode: String(assignmentData.joinCode || assignmentData.code || "").trim().toUpperCase(),
            dueAtMs: getDueAtMsFromData(assignmentData),
            joinMethod: "assigned"
          }
        });
      });

      return items;
    }));

    const seenKeys = new Set();
    return assignmentGroups.flat().filter(function (item) {
      const key = item.quizId + "::" + item.source.classPath;
      if (seenKeys.has(key)) {
        return false;
      }
      seenKeys.add(key);
      return true;
    });
  }

  async function fetchQuizById(quizId, source) {
    const doc = await db.collection("quizzes").doc(quizId).get();
    if (!doc.exists) {
      return null;
    }

    const quiz = normalizeQuizDocument(doc.id, doc.data(), source);
    return quiz.questions.length > 0 ? quiz : null;
  }

  async function hydrateAssignedQuizItems() {
    const hydrated = await Promise.all(state.assignedQuizItems.map(async function (item) {
      const quiz = await fetchQuizById(item.quizId, item.source);
      if (!quiz) {
        return null;
      }
      return {
        quizId: quiz.id,
        quizTitle: quiz.title,
        questionCount: quiz.questions.length,
        source: item.source
      };
    }));

    return hydrated.filter(Boolean);
  }

  // Assigned-quiz UI removed; no render function needed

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
    if (percent == null || status === "pending_review") {
      return { label: "Pending Review", className: "pending" };
    }

    if (Number(percent) >= 75) {
      return { label: percent + "% (Pass)", className: "pass" };
    }

    return { label: percent + "% (Needs Improvement)", className: "fail" };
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
      const scoreLabel = attempt.autoGradablePoints > 0
        ? (attempt.earnedPoints + "/" + attempt.autoGradablePoints)
        : "Manual grading";
      const authorText = String(
        cleanAuthorName(attempt.quizAuthorName)
        || cleanAuthorName(attempt.createdByName)
        || cleanAuthorName(attempt.teacherName)
        || deriveNameFromEmail(attempt.quizAuthorEmail)
        || deriveNameFromEmail(attempt.createdByEmail)
        || deriveNameFromEmail(attempt.teacherEmail)
        || "Unknown Teacher"
      );

      return ""
        + "<article class='result-item' data-idx='" + idx + "'>"
        + "<div class='result-row'>"
        + "<div class='result-main'>"
        + "<h4>" + (attempt.quizTitle || "Untitled Quiz") + "</h4>"
        + "<p>Author: " + authorText + "</p>"
        + "<p>Score: " + scoreLabel + " • Submitted: " + formatAttemptDate(attempt.submittedAt) + "</p>"
        + "</div>"
        + "<div class='result-meta'><span class='grade-chip " + badge.className + "'>" + badge.label + "</span></div>"
        + "</div>"
        + "<div class='result-details' aria-hidden='true'>"
        + "<div class='text-sm text-slate-500 mt-3'>Duration: " + (attempt.durationSeconds ? (Math.round(attempt.durationSeconds/60) + ' min') : '—') + " • Questions: " + (attempt.totalQuestions||'—') + "</div>"
        + "<div class='mt-3 text-sm text-slate-700'>" + (attempt.studentNote ? ('Note: ' + attempt.studentNote) : '') + "</div>"
        + "</div>"
        + "</article>";
    }).join("");

    if (append) {
      elements.pastResultsList.insertAdjacentHTML('beforeend', html);
    } else {
      elements.pastResultsList.innerHTML = html;
    }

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

    const quizMetaById = {};
    await Promise.all(quizIds.map(function (quizId) {
      return db.collection('quizzes').doc(quizId).get().then(function (doc) {
        if (!doc.exists) {
          return;
        }
        const data = doc.data() || {};
        quizMetaById[quizId] = {
          createdBy: String(data.createdBy || ''),
          createdByEmail: String(data.createdByEmail || ''),
          createdByName: String(data.createdByName || '')
        };
      }).catch(function () {
        // Ignore individual lookup failures and continue.
      });
    }));

    const ownerIds = Array.from(new Set(Object.keys(quizMetaById).map(function (quizId) {
      return String((quizMetaById[quizId] && quizMetaById[quizId].createdBy) || '').trim();
    }).filter(Boolean)));

    const ownerMetaByUid = {};
    await Promise.all(ownerIds.map(function (uid) {
      return db.collection('users').doc(uid).get().then(function (doc) {
        if (!doc.exists) {
          return;
        }
        const data = doc.data() || {};
        const fullName = [String(data.firstname || '').trim(), String(data.lastname || '').trim()].filter(Boolean).join(' ').trim();
        ownerMetaByUid[uid] = {
          name: fullName,
          email: String(data.email || '')
        };
      }).catch(function () {
        // Ignore individual lookup failures and continue.
      });
    }));

    attempts.forEach(function (attempt) {
      if (String(attempt.quizAuthorName || attempt.quizAuthorEmail || '').trim()) {
        return;
      }

      const quizId = String(attempt.quizId || '').trim();
      const meta = quizMetaById[quizId];
      if (!meta) {
        return;
      }

      const owner = ownerMetaByUid[meta.createdBy] || {};
      attempt.quizAuthorUid = meta.createdBy || '';
      attempt.quizAuthorEmail = meta.createdByEmail || owner.email || '';
      attempt.quizAuthorName =
        cleanAuthorName(meta.createdByName)
        || cleanAuthorName(owner.name)
        || deriveNameFromEmail(meta.createdByEmail)
        || deriveNameFromEmail(owner.email)
        || '';
    });
  }

  async function fetchPastAttemptsForUser(user) {
    const attempts = [];
    const seen = new Set();

    const byUid = await db.collection("quizAttempts")
      .where("userId", "==", user.uid)
      .limit(30)
      .get();

    byUid.forEach(function (doc) {
      if (!seen.has(doc.id)) {
        seen.add(doc.id);
        const data = doc.data() || {};
        data._attemptId = doc.id;
        attempts.push(data);
      }
    });

    if (user.email) {
      const byEmail = await db.collection("quizAttempts")
        .where("userEmail", "==", user.email)
        .limit(30)
        .get();

      byEmail.forEach(function (doc) {
        if (!seen.has(doc.id)) {
          seen.add(doc.id);
          const data = doc.data() || {};
          data._attemptId = doc.id;
          attempts.push(data);
        }
      });
    }

    await enrichAttemptAuthors(attempts);

    attempts.sort(function (a, b) {
      const aMs = a.submittedAt && typeof a.submittedAt.toMillis === "function" ? a.submittedAt.toMillis() : 0;
      const bMs = b.submittedAt && typeof b.submittedAt.toMillis === "function" ? b.submittedAt.toMillis() : 0;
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

  function beginQuizSession(quiz) {
    state.currentQuiz = quiz;
    state.currentQuestionIndex = 0;
    state.answers = {};
    state.startedAtMs = Date.now();
    state.submitting = false;

    const hasDraft = loadDraftFromStorage();
    if (!hasDraft) {
      saveDraftToStorage();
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

  function applyQuiz(quiz) {
    try {
      if (window.__QUIZ_TAKE_MODE && window.__QUIZ_TAKE_HOOKS && typeof window.__QUIZ_TAKE_HOOKS.prepareStart === "function") {
        window.__QUIZ_TAKE_HOOKS.prepareStart(quiz, function () {
          beginQuizSession(quiz);
        });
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
    setView("join");
    setElementText(elements.quizTitle, "Student Quiz Hub");
    setElementText(elements.quizSubtitle, "Join with code or invite link to begin.");
  }

  async function joinUsingAssignmentMeta(item) {
    try {
      if (!item || !item.quizId) {
        notifyJoinFailure("Invalid assignment details.");
        return;
      }

      await ensureSourceDueAtMs(item.source || {});

      const quiz = await fetchQuizById(item.quizId, item.source);
      if (!quiz) {
        notifyJoinFailure("Quiz not found or no questions yet.");
        return;
      }

      const availability = evaluateQuizAvailability(quiz, item.source || {});
      if (!availability.ok) {
        notifyJoinFailure(availability.reason);
        return;
      }

      const isTakeMode = Boolean(window.__QUIZ_TAKE_MODE);
      // If we're not in the dedicated focus page, navigate there instead
      if (!isTakeMode) {
        if (item.source && item.source.classPath) {
          await ensureStudentInClass(item.source.classPath);
        }

        const params = new URLSearchParams();
        params.set("quiz", String(item.quizId));
        if (item.source) {
          if (item.source.classPath) params.set("classPath", item.source.classPath);
          if (item.source.assignmentId) params.set("assignmentId", item.source.assignmentId);
          if (item.source.joinCode) params.set("code", item.source.joinCode);
        }
        if (item.source && item.source.durationMinutes) {
          params.set("duration", String(item.source.durationMinutes));
        }

        window.location.href = "quiz-take.html?" + params.toString();
        return;
      }

      if (item.source && item.source.classPath) {
        await ensureStudentInClass(item.source.classPath);
      }

      const joinedDueMs = getQuizDueAtMs(quiz, item.source || {});
      const joinedDueText = joinedDueMs != null
        ? ("Joined successfully. Deadline: " + formatDueLabelFromMs(joinedDueMs) + ".")
        : "Joined successfully. No deadline for this quiz.";
      showJoinFeedback(joinedDueText, "success");
      applyQuiz(quiz);
    } catch (error) {
      console.error("Join failed:", error);
      notifyJoinFailure("Unable to join this quiz right now.");
    }
  }

  async function joinUsingCode(codeRaw) {
    if (state.joinLoading) {
      return;
    }

    state.lastJoinPopupKey = "";
    const code = String(codeRaw || "").trim().toUpperCase();
    if (!code) {
      notifyJoinFailure("Please enter a quiz code.");
      return;
    }

    setJoinLoading(true, "Checking quiz code...");
    showJoinFeedback("Checking code...", "neutral");

    try {
      // 1. Try assignments first (original logic)
      let snap = await db.collectionGroup("assignments").where("joinCode", "==", code).limit(10).get();
      if (snap.empty) {
        snap = await db.collectionGroup("assignments").where("code", "==", code).limit(10).get();
      }

      if (!snap.empty) {
        const candidates = snap.docs.map(function (assignmentDoc) {
          const assignmentData = assignmentDoc.data() || {};
          return {
            doc: assignmentDoc,
            data: assignmentData,
            dueAtMs: getDueAtMsFromData(assignmentData),
            assignedAtMs: getTimeMs(assignmentData.assignedAt || assignmentData.updatedAt || assignmentData.createdAt)
          };
        }).filter(function (entry) {
          return Boolean(entry.data && entry.data.quizId);
        });

        if (!candidates.length) {
          notifyJoinFailure("This code has no quiz assigned yet.");
          return;
        }

        const nowMs = Date.now();
        const byRecent = candidates.slice().sort(function (a, b) {
          return (Number(b.assignedAtMs) || 0) - (Number(a.assignedAtMs) || 0);
        });
        const dueValues = candidates
          .map(function (entry) { return entry.dueAtMs; })
          .filter(function (value) { return value != null; });
        const hasFutureDue = dueValues.some(function (value) { return value > nowMs; });
        const hasPastOrNowDue = dueValues.some(function (value) { return value <= nowMs; });

        // If every known deadline for this code is already due, block immediately.
        if (dueValues.length > 0 && !hasFutureDue && hasPastOrNowDue) {
          const latestDue = dueValues.slice().sort(function (a, b) { return b - a; })[0];
          notifyJoinFailure("This quiz is no longer available because the deadline passed on " + formatDueLabelFromMs(latestDue) + ".");
          return;
        }

        const activeEntry = byRecent.find(function (entry) {
          return entry.dueAtMs == null || entry.dueAtMs > nowMs;
        }) || byRecent[0];

        const assignmentDoc = activeEntry.doc;
        const assignmentData = activeEntry.data;

        const classRef = assignmentDoc.ref.parent.parent;
        let className = "Class";
        if (classRef) {
          const classDoc = await classRef.get();
          const classData = classDoc.exists ? classDoc.data() : {};
          className = classData.name || classData.code || "Class";
        }

        await joinUsingAssignmentMeta({
          quizId: String(assignmentData.quizId),
          source: {
            kind: "assignment",
            classPath: classRef ? classRef.path : "",
            className: className,
            assignmentId: assignmentDoc.id,
            joinCode: code,
            dueAtMs: activeEntry.dueAtMs,
            joinMethod: "code"
          }
        });
        return;
      }

      // 2. If not found in assignments, try quizzes collection (direct join)
      // try multiple common field names teachers might have used for join code
      const quizFields = ["share_code", "shareCode", "join_code", "joinCode", "code"];
      let quizDoc = null;
      for (let i = 0; i < quizFields.length; i++) {
        const field = quizFields[i];
        const snap = await db.collection("quizzes").where(field, "==", code).limit(1).get();
        if (!snap.empty) {
          quizDoc = snap.docs[0];
          console.log("joinUsingCode: matched quiz field", field);
          break;
        }
      }

      if (!quizDoc) {
        console.warn("joinUsingCode: no quiz matched code", code);
        notifyJoinFailure("Code not found. Check with your teacher.");
        return;
      }
      const quizData = quizDoc.data() || {};
      // Use a generic source for direct join
      const quiz = normalizeQuizDocument(quizDoc.id, quizData, { kind: "direct", joinCode: code });
      const availability = evaluateQuizAvailability(quiz, { kind: "direct", joinCode: code });
      if (!availability.ok) {
        notifyJoinFailure(availability.reason);
        return;
      }
      const isTakeMode = Boolean(window.__QUIZ_TAKE_MODE);
      // If not in focus mode, open the focus page instead of applying inline
      if (!isTakeMode) {
        const params = new URLSearchParams();
        params.set("code", code);
        window.location.href = "quiz-take.html?" + params.toString();
        return;
      }

      const joinedDueMs = getQuizDueAtMs(quiz, quiz.source || {});
      const joinedDueText = joinedDueMs != null
        ? ("Joined successfully. Deadline: " + formatDueLabelFromMs(joinedDueMs) + ".")
        : "Joined successfully. No deadline for this quiz.";
      showJoinFeedback(joinedDueText, "success");
      applyQuiz(quiz);
    } catch (error) {
      console.error("Error joining with code:", error);
      notifyJoinFailure("Unable to join using this code right now.");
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
      const classPath = params.get("classPath");
      const professorId = params.get("professorId");
      const classId = params.get("classId");
      const assignmentId = params.get("assignmentId");

      let resolvedClassPath = classPath || "";
      if (!resolvedClassPath && professorId && classId) {
        resolvedClassPath = "professors/" + professorId + "/classes/" + classId;
      }

      if (quizId) {
        return {
          mode: "direct",
          quizId: quizId,
          classPath: resolvedClassPath,
          assignmentId: assignmentId || ""
        };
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
    setJoinLoading(true, "Opening invite link...");
    const parsed = parseLink(rawLink);
    if (!parsed) {
      notifyJoinFailure("Please paste a valid invite link.");
      setJoinLoading(false);
      return;
    }

    if (parsed.mode === "code") {
      // Hand off to code join flow so users see the expected
      // "Checking quiz code..." loading step exactly once.
      setJoinLoading(false);
      await joinUsingCode(parsed.code);
      return;
    }

    if (!parsed.quizId) {
      notifyJoinFailure("Invite link is missing quiz ID.");
      setJoinLoading(false);
      return;
    }

    if (!parsed.classPath) {
      notifyJoinFailure("Invite link must include class details so the attempt goes to teacher records.");
      setJoinLoading(false);
      return;
    }

    try {
      let className = "Class";
      if (parsed.classPath) {
        const classDoc = await db.doc(parsed.classPath).get();
        const classData = classDoc.exists ? classDoc.data() : {};
        className = classData.name || classData.code || "Class";
      }

      await joinUsingAssignmentMeta({
        quizId: parsed.quizId,
        source: {
          kind: "invite-link",
          classPath: parsed.classPath || "",
          className: className,
          assignmentId: parsed.assignmentId || "",
          joinMethod: "link"
        }
      });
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

    if (elements.joinWithCodeBtn) {
      elements.joinWithCodeBtn.addEventListener("click", function () {
        joinUsingCode(elements.quizCodeInput ? elements.quizCodeInput.value : "");
      });
    }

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

    window.addEventListener("beforeunload", function () {
      if (state.pastAttemptsRefreshTimer) {
        clearInterval(state.pastAttemptsRefreshTimer);
        state.pastAttemptsRefreshTimer = null;
      }
      if (state.currentQuiz && !state.submitting) {
        saveDraftToStorage();
      }
    });
  }

  function readPreFilledInviteFromQuery() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const invite = params.get("invite");

    if (code) {
      elements.quizCodeInput.value = code;
      return { type: "code", value: code };
    }

    if (invite) {
      elements.quizLinkInput.value = invite;
      return { type: "link", value: invite };
    }

    return null;
  }

  async function initializeForAuthenticatedUser(user) {
    state.user = user;

    const userDoc = await db.collection("users").doc(user.uid).get();
    if (!userDoc.exists) {
      throw new Error("User profile not found.");
    }

    const userData = userDoc.data() || {};
const role = String(userData.role || "student").toLowerCase();
    if (role !== "student") {
      window.location.href = (role === "professor" || role === "teacher") ? "professor-dashboard.html" : "landingPage.html";
      return;
    }

    state.userData = userData;
    updateStudentIdentity(userData, user);
    await loadEntryStateData();
    startPastAttemptsAutoRefresh();

    const prefilled = readPreFilledInviteFromQuery();
    if (prefilled) {
      if (prefilled.type === "code") {
        await joinUsingCode(prefilled.value);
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

    auth.onAuthStateChanged(function (user) {
      if (!user) {
        if (typeof window.supabase !== 'undefined') {
          window.location.href = "login.html";
        }
        return;
      }

      initializeForAuthenticatedUser(user)
        .catch(function (error) {
          console.error("Student quiz initialization error:", error);
          showError(error.message || "Unable to initialize the student quiz module.");
        });
    });
  }

  // Expose a minimal API so a separate focus-mode page can integrate
  // without duplicating the quiz logic. This intentionally exposes
  // readonly accessors and a few actions used by the focus page.
  window.StudentQuiz = {
    getState: function () { return state; },
    submit: submitQuiz,
    applyQuiz: applyQuiz,
    leaveQuiz: leaveQuiz,
    saveDraft: saveDraftToStorage,
    joinUsingCode: joinUsingCode,
    joinUsingLink: joinUsingLink
  };

  initialize();
})();
