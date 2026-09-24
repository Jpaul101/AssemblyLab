(function () {
  const state = {
    user: null,
    userData: null,
    lesson: null,
    currentSectionIndex: 0,
    attemptId: null,
    progressRowId: null,
    sectionChecks: {},
    xp: 0,
    streak: 0,
    solvedCount: 0,
    lastUnlockedIndex: -1,
    justUnlockedIndex: -1,
    lessonCompleted: false,
    completionModalShown: false,
    // The "Ready to start?" gate belongs to the first challenge only; once the
    // student commits to it (or already has progress) later steps open directly.
    gateDismissed: false,
    lastSaveToastAt: 0,
    saveToastTimer: null,
    joinLoading: false
  };

  // Teacher "Preview as student" (?preview=teacher): same student UI, no
  // class join, no persistence. Teacher can try drafts without publishing.
  function isTeacherPreview() {
    try {
      return new URLSearchParams(window.location.search).get("preview") === "teacher";
    } catch (e) { return false; }
  }
  function showTeacherPreviewBanner() {
    try {
      var banner = document.getElementById("teacherPreviewBanner");
      if (!banner) return;
      banner.hidden = false;
      banner.classList.add("is-visible");
      var exit = document.getElementById("teacherPreviewExitBtn");
      if (exit && !exit.dataset.bound) {
        exit.dataset.bound = "1";
        exit.addEventListener("click", function () {
          window.location.href = "teacherLesson.html";
        });
      }
      var back = document.getElementById("topBackToHubBtn");
      if (back) back.innerHTML = '<i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Back to lessons';
    } catch (e) {}
  }

  // Uniform 60s SWR — same as class/quiz hubs
  const LESSON_CACHE_KEY = "al_student_lesson_cache_v1";
  const LESSON_CACHE_TTL = 60000;
  function lessonSaveCache(payload) {
    try { localStorage.setItem(LESSON_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: payload })); } catch (e) {}
  }
  function lessonRestoreCache() {
    try {
      const raw = localStorage.getItem(LESSON_CACHE_KEY);
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.ts || Date.now() - p.ts > LESSON_CACHE_TTL) return null;
      return p.data;
    } catch (e) { return null; }
  }

  const elements = {
    lessonWelcome: document.getElementById("lessonWelcome"),
    xpChip: document.getElementById("xpChip"),
    streakChip: document.getElementById("streakChip"),
    solvedChip: document.getElementById("solvedChip"),
    joinFeedback: document.getElementById("joinFeedback"),
    currentLessonLabel: document.getElementById("currentLessonLabel"),
    lessonStepStat: document.getElementById("lessonStepStat"),
    lessonSolvedStat: document.getElementById("lessonSolvedStat"),
    lessonStateStat: document.getElementById("lessonStateStat"),
    shortcutHintBtn: document.getElementById("shortcutHintBtn"),
    shortcutPanel: document.getElementById("shortcutPanel"),
    focusModeBtn: document.getElementById("focusModeBtn"),
    topBackToHubBtn: document.getElementById("topBackToHubBtn"),
    refreshLibraryBtn: document.getElementById("refreshLibraryBtn"),
    assessmentLibraryList: document.getElementById("assessmentLibraryList"),
    assessmentLibraryEmpty: document.getElementById("assessmentLibraryEmpty"),
    lessonWorkspace: document.getElementById("lessonWorkspace"),
    lessonTitleSide: document.getElementById("lessonTitleSide"),
    lessonMeta: document.getElementById("lessonMeta"),
    lessonProgressFill: document.getElementById("lessonProgressFill"),
    lessonProgressText: document.getElementById("lessonProgressText"),
    lessonPathList: document.getElementById("lessonPathList"),
    sectionTitle: document.getElementById("sectionTitle"),
    challengeTypeChip: document.getElementById("challengeTypeChip"),
    sectionBloom: document.getElementById("sectionBloom"),
    sectionPosition: document.getElementById("sectionPosition"),
    sectionBody: document.getElementById("sectionBody"),
    challengeBox: document.getElementById("challengeBox"),
    challengePrompt: document.getElementById("challengePrompt"),
    challengeTemplate: document.getElementById("challengeTemplate"),
    challengeAnswerInput: document.getElementById("challengeAnswerInput"),
    challengeOptions: document.getElementById("challengeOptions"),
    flagGrid: document.getElementById("flagGrid"),
    flagZfInput: document.getElementById("flagZfInput"),
    flagCfInput: document.getElementById("flagCfInput"),
    flagSfInput: document.getElementById("flagSfInput"),
    checkChallengeBtn: document.getElementById("checkChallengeBtn"),
    challengeFeedback: document.getElementById("challengeFeedback"),
    prevSectionBtn: document.getElementById("prevSectionBtn"),
    nextSectionBtn: document.getElementById("nextSectionBtn"),
    completeLessonBtn: document.getElementById("completeLessonBtn"),
    backToLessonHubBtn: document.getElementById("backToLessonHubBtn"),
    lessonCompleteOverlay: document.getElementById("lessonCompleteOverlay"),
    lessonCompleteCopy: document.getElementById("lessonCompleteCopy"),
    completeBackToHubBtn: document.getElementById("completeBackToHubBtn"),
    completeRetakeBtn: document.getElementById("completeRetakeBtn"),
    doStartBtn: document.getElementById("doStartBtn"),
    saveProgressToast: document.getElementById("saveProgressToast")
  };

  function setJoinFeedback(message, tone) {
    if (!elements.joinFeedback) return;
    elements.joinFeedback.textContent = message || "";
    elements.joinFeedback.classList.remove("error", "success");
    if (tone === "error") elements.joinFeedback.classList.add("error");
    if (tone === "success") elements.joinFeedback.classList.add("success");
  }

  function ensureLessonJoinLoadingOverlay() {
    let overlay = document.getElementById("lessonJoinLoadingOverlay");
    if (overlay) return overlay;

    if (!document.getElementById("lessonJoinLoadingOverlayStyles")) {
      const style = document.createElement("style");
      style.id = "lessonJoinLoadingOverlayStyles";
      style.textContent = ""
        + ".lesson-join-loading-overlay { position: fixed; inset: 0; z-index: 11800; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15, 23, 42, 0.45); }"
        + ".lesson-join-loading-overlay.hidden { display: none !important; }"
        + ".lesson-join-loading-card { min-width: 240px; max-width: 92vw; border-radius: 14px; border: 1px solid var(--border, #cbd5e1); background: var(--surface, #ffffff); color: var(--ink, #0f172a); box-shadow: 0 18px 40px rgba(15, 23, 42, 0.22); padding: 14px 16px; display: flex; align-items: center; gap: 10px; }"
        + ".lesson-join-loading-spinner { width: 18px; height: 18px; border-radius: 999px; border: 2px solid var(--border, #cbd5e1); border-top-color: var(--accent, #2563eb); animation: lesson-join-spin 0.8s linear infinite; flex: 0 0 auto; }"
        + ".lesson-join-loading-text { font-size: 13px; font-weight: 700; color: var(--ink, #0f172a); }"
        + "@keyframes lesson-join-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }"
        + "@media (prefers-reduced-motion: reduce) { .lesson-join-loading-spinner { animation: none; } }";
      document.head.appendChild(style);
    }

    overlay = document.createElement("div");
    overlay.id = "lessonJoinLoadingOverlay";
    overlay.className = "lesson-join-loading-overlay hidden";
    overlay.innerHTML = ""
      + "<div class='lesson-join-loading-card' role='status' aria-live='polite'>"
      + "<span class='lesson-join-loading-spinner' aria-hidden='true'></span>"
      + "<span id='lessonJoinLoadingText' class='lesson-join-loading-text'>Checking lesson code...</span>"
      + "</div>";
    document.body.appendChild(overlay);
    return overlay;
  }

  function setLessonJoinLoading(isLoading, label) {
    const overlay = ensureLessonJoinLoadingOverlay();
    if (!overlay) return;

    state.joinLoading = !!isLoading;
    const textEl = overlay.querySelector("#lessonJoinLoadingText");
    if (textEl && label) {
      textEl.textContent = String(label);
    }

    const skeleton = document.getElementById("lessonSkeletonOverlay");
    const main = document.querySelector("main");

    if (state.joinLoading) {
      overlay.classList.remove("hidden");
      if (elements.joinLessonBtn) elements.joinLessonBtn.disabled = true;
      if (skeleton && elements.lessonWorkspace && elements.lessonWorkspace.classList.contains("hidden")) {
        skeleton.classList.remove("hidden");
        skeleton.setAttribute("aria-hidden", "false");
      }
      if (main) main.setAttribute("aria-busy", "true");
    } else {
      overlay.classList.add("hidden");
      if (elements.joinLessonBtn) elements.joinLessonBtn.disabled = false;
      if (skeleton) {
        skeleton.classList.add("hidden");
        skeleton.setAttribute("aria-hidden", "true");
      }
      if (main) main.removeAttribute("aria-busy");
    }
  }

  function ensureLessonJoinErrorModal() {
    let modal = document.getElementById("lessonJoinErrorModal");
    if (modal) return modal;

    if (!document.getElementById("lessonJoinErrorModalStyles")) {
      const style = document.createElement("style");
      style.id = "lessonJoinErrorModalStyles";
      style.textContent = ""
        + ".lesson-join-error-overlay { position: fixed; inset: 0; z-index: 13000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15, 23, 42, 0.56); }"
        + ".lesson-join-error-overlay.hidden { display: none !important; }"
        + ".lesson-join-error-card { width: min(460px, 100%); border-radius: 16px; border: 1px solid #fecaca; background: var(--surface, #ffffff); color: var(--ink, #0f172a); box-shadow: 0 20px 45px rgba(15, 23, 42, 0.24); overflow: hidden; }"
        + ".lesson-join-error-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; background: rgba(225, 29, 72, 0.08); border-bottom: 1px solid #fecdd3; }"
        + ".lesson-join-error-icon { width: 26px; height: 26px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-weight: 900; color: #ffffff; background: #e11d48; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; }"
        + ".lesson-join-error-title { margin: 0; color: #e11d48; font-size: 15px; font-weight: 800; line-height: 1.2; }"
        + ".lesson-join-error-body { padding: 14px 16px; color: var(--ink, #0f172a); font-size: 14px; line-height: 1.45; }"
        + ".lesson-join-error-actions { display: flex; justify-content: flex-end; padding: 0 16px 14px; }"
        + ".lesson-join-error-btn { border: 1px solid #e11d48; background: #e11d48; color: #ffffff; border-radius: 10px; padding: 12px 18px; min-height: 44px; font-size: 13px; font-weight: 700; cursor: pointer; }"
        + ".lesson-join-error-btn:focus-visible { outline: 3px solid var(--accent, #2563eb); outline-offset: 2px; }";
      document.head.appendChild(style);
    }

    modal = document.createElement("div");
    modal.id = "lessonJoinErrorModal";
    modal.className = "lesson-join-error-overlay hidden";
    modal.innerHTML = ""
      + "<div class='lesson-join-error-card' role='dialog' aria-modal='true' aria-labelledby='lessonJoinErrorTitle'>"
      + "<div class='lesson-join-error-head'>"
      + "<span class='lesson-join-error-icon' aria-hidden='true'>!</span>"
      + "<h3 id='lessonJoinErrorTitle' class='lesson-join-error-title'>Joining lesson failed</h3>"
      + "</div>"
      + "<div id='lessonJoinErrorMessage' class='lesson-join-error-body'></div>"
      + "<div class='lesson-join-error-actions'>"
      + "<button id='lessonJoinErrorCloseBtn' class='lesson-join-error-btn' type='button'>Okay</button>"
      + "</div>"
      + "</div>";
    document.body.appendChild(modal);

    // accessible close that restores focus and removes key handlers
    const closeModal = function () {
      modal.style.display = "none";
      modal.setAttribute("aria-hidden", "true");
      modal.classList.add("hidden");
      try {
        document.removeEventListener("keydown", modal._trapKey);
      } catch (e) {}
      if (modal._lastActiveElement && typeof modal._lastActiveElement.focus === "function") {
        modal._lastActiveElement.focus();
      }
      modal._lastActiveElement = null;
      modal._trapKey = null;
    };

    const closeBtn = modal.querySelector("#lessonJoinErrorCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    modal.addEventListener("click", function (event) {
      if (event.target === modal) closeModal();
    });

    modal.setAttribute("tabindex", "-1");

    return modal;
  }

  function showLessonJoinErrorModal(reasonText) {
    const modal = ensureLessonJoinErrorModal();
    if (!modal) return;

    const messageEl = modal.querySelector("#lessonJoinErrorMessage");
    if (messageEl) {
      messageEl.textContent = String(reasonText || "Unable to join lesson right now.");
    }

    // hide loading UI and skeleton to ensure modal is visible
    setLessonJoinLoading(false);

    modal._lastActiveElement = document.activeElement;
    modal.classList.remove("hidden");
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");

    // focus the close button and trap focus inside the modal
    const closeBtn = modal.querySelector("#lessonJoinErrorCloseBtn");
    if (closeBtn) {
      closeBtn.focus();
      modal._trapKey = function (e) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeBtn.click();
          return;
        }
        if (e.key === "Tab") {
          // simple trap: keep focus on close button (modal has single interactive control)
          e.preventDefault();
          closeBtn.focus();
        }
      };
      document.addEventListener("keydown", modal._trapKey);
    }

    window.setTimeout(function () {
      try {
        const computed = window.getComputedStyle(modal);
        const invisible = computed.display === "none" || computed.visibility === "hidden";
        if (invisible) {
          window.alert("Joining lesson failed\n\n" + String(reasonText || "Unable to join lesson right now."));
        }
      } catch (error) {
        // Ignore fallback failures.
      }
    }, 30);
  }

  function notifyLessonJoinFailure(message) {
    const reason = String(message || "Unable to join lesson right now.").trim() || "Unable to join lesson right now.";
    setJoinFeedback(reason, "error");
    showLessonJoinErrorModal(reason);
  }

  function showSaveToast() {
    if (!elements.saveProgressToast) return;
    const now = Date.now();
    if (now - state.lastSaveToastAt < 6500) return;
    state.lastSaveToastAt = now;

    elements.saveProgressToast.classList.add("is-visible");
    elements.saveProgressToast.removeAttribute("aria-hidden");
    if (state.saveToastTimer) {
      clearTimeout(state.saveToastTimer);
    }
    state.saveToastTimer = setTimeout(function () {
      elements.saveProgressToast.classList.remove("is-visible");
      elements.saveProgressToast.setAttribute("aria-hidden", "true");
      state.saveToastTimer = null;
    }, 1400);
  }

  function normalizeSections(rawSections) {
    if (!Array.isArray(rawSections)) return [];
    return rawSections
      .map(function (item, index) {
        return {
          content_id: String(item.content_id || ("section_" + (index + 1))),
          title: String(item.title || "Section " + (index + 1)),
          content: String(item.content || ""),
          bloomLevel: String(item.bloomLevel || "remember"),
          contentOrder: Number(item.contentOrder || (index + 1)),
          interaction: item.interaction || { type: "none" }
        };
      })
      .sort(function (a, b) { return a.contentOrder - b.contentOrder; });
  }

  function setChallengeFeedback(message, tone) {
    elements.challengeFeedback.textContent = message || "";
    elements.challengeFeedback.classList.remove("success", "error", "neutral");
    if (tone === "success") elements.challengeFeedback.classList.add("success");
    if (tone === "error") elements.challengeFeedback.classList.add("error");
    if (tone === "neutral") elements.challengeFeedback.classList.add("neutral");
  }

  function setSessionState(text, stateType) {
    if (!elements.lessonStateStat) return;
    elements.lessonStateStat.textContent = text || "";
    elements.lessonStateStat.setAttribute("data-state", stateType || "info");
  }

  function updateSessionIndicators(section, totalSections) {
    const sections = (state.lesson && state.lesson.sections) || [];
    const solvedCount = sections.filter(function (item) {
      return sectionCountsAsCompleteForUnlock(item);
    }).length;

    if (elements.lessonStepStat) {
      elements.lessonStepStat.textContent = "Step " + (state.currentSectionIndex + 1) + "/" + totalSections;
      elements.lessonStepStat.setAttribute("data-state", "info");
    }

    if (elements.lessonSolvedStat) {
      elements.lessonSolvedStat.textContent = "Solved " + solvedCount + "/" + totalSections;
      elements.lessonSolvedStat.setAttribute("data-state", solvedCount === totalSections ? "good" : "info");
    }

    if (!section) {
      setSessionState("Preparing...", "info");
      return;
    }

    if (isLessonFullyResolved()) {
      setSessionState("All steps solved", "good");
      return;
    }

    if (hasInteractiveChallenge(section)) {
      setSessionState(isSectionSolved(section) ? "Challenge solved" : "Challenge pending", isSectionSolved(section) ? "good" : "warn");
      return;
    }

    setSessionState("Concept step", "info");
  }

  function updateGamificationChips() {
    if (elements.xpChip) elements.xpChip.textContent = "XP: " + state.xp;
    if (elements.streakChip) elements.streakChip.textContent = "Streak: " + state.streak;
    if (elements.solvedChip) elements.solvedChip.textContent = "Solved: " + state.solvedCount;
  }

  function getCurrentChallengeAnswer() {
    const section = state.lesson && state.lesson.sections[state.currentSectionIndex];
    if (!section || !section.interaction) return "";
    const type = String(section.interaction.type || "none");

    if (type === "fill_blank") {
      return String(elements.challengeAnswerInput ? elements.challengeAnswerInput.value : "").trim();
    }
    if (type === "mcq") {
      const chosen = elements.challengeOptions
        ? elements.challengeOptions.querySelector("input[name='challengeOption']:checked")
        : null;
      if (!chosen) return "";
      const options = Array.isArray(section.interaction.options) ? section.interaction.options : [];
      const idx = Number(chosen.value);
      return String(options[idx] != null ? options[idx] : ("Option " + (idx + 1)));
    }
    if (type === "flag_toggle") {
      const flags = [];
      if (elements.flagZfInput && elements.flagZfInput.checked) flags.push("ZF");
      if (elements.flagCfInput && elements.flagCfInput.checked) flags.push("CF");
      if (elements.flagSfInput && elements.flagSfInput.checked) flags.push("SF");
      return flags.join(" ");
    }
    return "";
  }

  function markSectionAttempt(section, solved) {
    if (!section) return;
    const key = section.content_id;
    const previous = state.sectionChecks[key] || { solved: false, attempts: 0 };
    const wasSolved = previous.solved;
    state.sectionChecks[key] = {
      solved: previous.solved || solved,
      attempts: previous.attempts + 1,
      lastAnswer: getCurrentChallengeAnswer()
    };

    if (solved) {
      state.streak += 1;
      if (!wasSolved) {
        state.xp += 10;
        state.solvedCount += 1;
      }
    } else {
      state.streak = 0;
    }

    updateGamificationChips();
  }

  function isSectionSolved(section) {
    if (!section) return false;
    const result = state.sectionChecks[section.content_id];
    return Boolean(result && result.solved);
  }

  function hasInteractiveChallenge(section) {
    if (!section || !section.interaction) return false;
    const type = String(section.interaction.type || "none");
    return type !== "none";
  }

  function sectionCountsAsCompleteForUnlock(section) {
    if (!section) return false;
    if (!hasInteractiveChallenge(section)) return true;
    return isSectionSolved(section);
  }

  function isLessonFullyResolved() {
    const sections = (state.lesson && state.lesson.sections) || [];
    if (!sections.length) return false;
    return sections.every(function (section) {
      return sectionCountsAsCompleteForUnlock(section);
    });
  }

  // Progress is work DONE, not the cursor's position. The old formula
  // ((currentIndex + 1) / total) counted the step you were standing on as
  // finished, so merely opening a 3-step lesson stored 33% before answering
  // anything. Count the challenges actually solved; a pure reading lesson (no
  // challenges) falls back to its completed steps.
  function lessonProgressPercent() {
    // A finished lesson is 100% regardless of how it was scored, so a completed
    // card never reads as partial.
    if (state.lessonCompleted) return 100;
    const sections = (state.lesson && state.lesson.sections) || [];
    if (!sections.length) return 0;
    const challenges = sections.filter(function (section) { return hasInteractiveChallenge(section); });
    if (challenges.length) {
      const solved = challenges.filter(function (section) { return isSectionSolved(section); }).length;
      return Math.round((solved / challenges.length) * 100);
    }
    const done = sections.filter(function (section) {
      return sectionCountsAsCompleteForUnlock(section);
    }).length;
    return Math.round((done / sections.length) * 100);
  }

  function refreshProgressBar() {
    const progress = lessonProgressPercent();
    if (elements.lessonProgressFill) elements.lessonProgressFill.style.width = progress + "%";
    if (elements.lessonProgressText) elements.lessonProgressText.textContent = progress + "% complete";
    const progressBar = document.getElementById("lessonProgressBar");
    if (progressBar) progressBar.setAttribute("aria-valuenow", String(progress));
  }

  function hasSolvedAnyChallenge() {
    return ((state.lesson && state.lesson.sections) || []).some(function (section) {
      return isSectionSolved(section);
    });
  }

  // Show the start gate only until the student has entered the first challenge
  // (or already has progress); later questions open straight onto the question.
  function updateStartGate() {
    const pane = document.querySelector(".do-pane");
    if (!pane) return;
    const gated = !state.gateDismissed && !state.lessonCompleted && !hasSolvedAnyChallenge();
    pane.classList.toggle("is-gated", gated);
  }

  // A step is a question. A concept-only section is the reading that a question
  // tests, not a step of its own, so it is never the current position and never
  // counted in "Section x of y". A reading-only lesson (no challenges at all)
  // falls back to every section so it still reads as a sequence.
  function stepIndices() {
    const sections = (state.lesson && state.lesson.sections) || [];
    const indices = [];
    sections.forEach(function (section, index) {
      if (hasInteractiveChallenge(section)) indices.push(index);
    });
    return indices.length ? indices : sections.map(function (_, index) { return index; });
  }

  function stepPosition(index) {
    return stepIndices().indexOf(index) + 1;
  }

  function clampToStep(index) {
    const steps = stepIndices();
    if (!steps.length || steps.indexOf(index) !== -1) return index;
    for (let i = 0; i < steps.length; i += 1) {
      if (steps[i] >= index) return steps[i];
    }
    return steps[steps.length - 1];
  }

  function isLastStep() {
    const steps = stepIndices();
    if (!steps.length) return true;
    return state.currentSectionIndex === steps[steps.length - 1];
  }

  function moveStep(delta) {
    const steps = stepIndices();
    if (!steps.length) return;
    const pos = steps.indexOf(state.currentSectionIndex);
    const next = Math.max(0, Math.min(steps.length - 1, (pos === -1 ? 0 : pos) + delta));
    if (steps[next] === state.currentSectionIndex) return;
    state.currentSectionIndex = steps[next];
    renderSection();
  }

  function getMaxUnlockedIndex() {
    const sections = (state.lesson && state.lesson.sections) || [];
    if (!sections.length) return -1;

    let unlocked = 0;
    for (let i = 0; i < sections.length - 1; i += 1) {
      if (sectionCountsAsCompleteForUnlock(sections[i])) {
        unlocked = i + 1;
      } else {
        break;
      }
    }

    return unlocked;
  }

  function getMilestoneForIndex(index, total) {
    if (index === 0) return { icon: "fa-flag", label: "Start" };
    if (index === total - 1) return { icon: "fa-trophy", label: "Finish" };
    if (total >= 5 && index === total - 2) return { icon: "fa-crown", label: "Boss" };
    if (index === Math.floor((total - 1) / 2)) return { icon: "fa-star", label: "Checkpoint" };
    return null;
  }

  function renderChallenge(section) {
    const interaction = (section && section.interaction) || { type: "none" };
    const type = String(interaction.type || "none");
    const solved = isSectionSolved(section);

    if (elements.challengeTypeChip) {
      const labels = {
        none: "Concept",
        fill_blank: "Fill Blank",
        mcq: "MCQ",
        flag_toggle: "Flags"
      };
      elements.challengeTypeChip.textContent = labels[type] || "Practice";
    }

    elements.challengeAnswerInput.classList.add("hidden");
    elements.challengeOptions.classList.add("hidden");
    elements.flagGrid.classList.add("hidden");
    elements.challengeTemplate.classList.add("hidden");
    elements.challengeOptions.innerHTML = "";
    setChallengeFeedback(solved ? "Challenge solved. Great work." : "", solved ? "success" : "neutral");

    if (type === "none") {
      elements.challengeBox.classList.add("hidden");
      elements.nextSectionBtn.disabled = state.currentSectionIndex >= (state.lesson.sections.length - 1);
      return;
    }

    elements.challengeBox.classList.remove("hidden");
    elements.challengePrompt.textContent = String(interaction.prompt || "Complete this quick check to continue.");
    elements.nextSectionBtn.disabled = !solved || state.currentSectionIndex >= (state.lesson.sections.length - 1);

    if (type === "fill_blank") {
      // The black tab is the code to complete. Never show it when it is just the
      // expected answer (older lessons stored the whole code as the template) —
      // that would hand the student the solution.
      const template = String(interaction.codeTemplate || "").trim();
      const expected = String(interaction.answer || "").trim();
      if (template && template.toUpperCase() !== expected.toUpperCase()) {
        elements.challengeTemplate.textContent = template;
        elements.challengeTemplate.classList.remove("hidden");
      }
      elements.challengeAnswerInput.placeholder = "Type the missing part";
      elements.challengeAnswerInput.value = "";
      elements.challengeAnswerInput.classList.remove("hidden");
      return;
    }

    if (type === "mcq") {
      const options = Array.isArray(interaction.options) ? interaction.options : [];
      elements.challengeOptions.innerHTML = options.map(function (option, index) {
        return ""
          + "<label style='display:flex;gap:8px;align-items:flex-start;'>"
          + "<input type='radio' name='challengeOption' value='" + index + "'>"
          + "<span>" + esc(option) + "</span>"
          + "</label>";
      }).join("");
      elements.challengeOptions.setAttribute("role", "radiogroup");
      elements.challengeOptions.setAttribute("aria-label", "Answer choices");
      elements.challengeOptions.classList.remove("hidden");
      return;
    }

    if (type === "flag_toggle") {
      elements.flagZfInput.checked = false;
      elements.flagCfInput.checked = false;
      elements.flagSfInput.checked = false;
      elements.flagGrid.classList.remove("hidden");
    }
  }

function renderLessonPath() {
    if (!elements.lessonPathList) return;
    const sections = (state.lesson && state.lesson.sections) || [];
    if (!sections.length) {
      elements.lessonPathList.innerHTML = "<p class='status-note'>No steps yet.</p>";
      return;
    }

    const maxUnlockedIndex = getMaxUnlockedIndex();
    const previousUnlocked = state.lastUnlockedIndex;
    state.justUnlockedIndex = (previousUnlocked >= 0 && maxUnlockedIndex > previousUnlocked) ? (previousUnlocked + 1) : -1;
    state.lastUnlockedIndex = maxUnlockedIndex;

    const cards = sections.map(function (section, index) {
      const solved = isSectionSolved(section);
      const isCurrent = index === state.currentSectionIndex;
      const isUnlocked = index <= maxUnlockedIndex;
      let nodeClass = "map-node ";
      if (solved) nodeClass += "done";
      else if (isCurrent) nodeClass += "current";
      else if (isUnlocked) nodeClass += "unlocked";
      else nodeClass += "locked";

      return ""
        + "<div class='map-step'>"
        + "<button type='button' class='" + nodeClass + "' data-path-index='" + index + "' " + (isUnlocked ? "" : "disabled") + ">"
        + "<span class='map-node-index'>" + (index + 1) + "</span>"
        + "<span class='map-node-text'>"
        + "<strong>" + esc(section.title || "Section") + "</strong>"
        + "</span>"
        + "</button>"
        + "</div>";
    }).join("");

    elements.lessonPathList.innerHTML = cards;

    state.justUnlockedIndex = -1;
  }

  function evaluateChallenge(section) {
    const interaction = (section && section.interaction) || { type: "none" };
    const type = String(interaction.type || "none");

    if (type === "fill_blank") {
      const expected = String(interaction.answer || "").trim().toUpperCase();
      const userAnswer = String(elements.challengeAnswerInput.value || "").trim().toUpperCase();
      return Boolean(expected) && expected === userAnswer;
    }

    if (type === "mcq") {
      const chosen = elements.challengeOptions.querySelector("input[name='challengeOption']:checked");
      if (!chosen) return false;
      const selected = Number(chosen.value);
      const correct = Number(interaction.correctIndex || 0);
      return selected === correct;
    }

    if (type === "flag_toggle") {
      const expected = interaction.expected || { zf: false, cf: false, sf: false };
      return Boolean(elements.flagZfInput.checked) === Boolean(expected.zf)
        && Boolean(elements.flagCfInput.checked) === Boolean(expected.cf)
        && Boolean(elements.flagSfInput.checked) === Boolean(expected.sf);
    }

    return true;
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function hydrateLesson(docId, data) {
    return {
      id: docId,
      title: String(data.title || "Untitled Lesson"),
      description: String(data.description || ""),
      visibility: String(data.visibility || "class"),
      status: String(data.status || "draft"),
      bloomTaxonomy: data.bloom_taxonomy || { primaryLevel: "remember", outcomes: [] },
      sections: normalizeSections(data.lesson_content || []),
      authorName: String(data.created_by_name || data.created_by_email || "Teacher"),
      authorEmail: String(data.created_by_email || ""),
      authorUid: String(data.created_by || "")
    };
  }


  async function findLessonById(lessonId) {
    const cacheKey = "al_lesson_id_" + String(lessonId || "").trim();
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && cached.ts && Date.now() - cached.ts < LESSON_CACHE_TTL && cached.data) return hydrateLesson(cached.data.id, cached.data);
    } catch (e) {}
    const id = String(lessonId || "").trim();
    if (!id) return null;
    const { data, error } = await window.supabase
      .from("lessons")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error || !data) return null;
    if (!isTeacherPreview()) {
      if (String(data.status || "").toLowerCase() !== "published") {
        return null;
      }
      if (data.is_active === false) {
        return null;
      }
    }
    try { localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data })); } catch (e) {}
    return hydrateLesson(data.id, data);
  }

  function setAssessmentLibraryState(items) {
    if (!elements.assessmentLibraryList || !elements.assessmentLibraryEmpty) return;

    if (!items.length) {
      elements.assessmentLibraryList.innerHTML = "";
      elements.assessmentLibraryEmpty.style.display = "block";
      return;
    }

    elements.assessmentLibraryEmpty.style.display = "none";
    elements.assessmentLibraryList.innerHTML = items.map(function (item) {
      const title = String(item.lessonTitle || "Untitled Lesson");
      const progress = Math.max(0, Math.min(100, Number(item.progressPercent || 0) || 0));
      const completed = Boolean(item.completed);
      const lastSeen = item.lastAccessedLabel || "Recently";
      return ""
        + "<article class='library-card'>"
        + "<div class='library-top'>"
        + "<h4 class='library-title'>" + esc(title) + "</h4>"
        + "<button type='button' class='ghost-btn' data-resume-lesson-id='" + escapeHtml(String(item.lessonId || "")) + "'>" + (completed ? "Review" : "Resume") + "</button>"
        + "</div>"
        + "<p class='library-meta'>Progress: " + progress + "% • " + (completed ? "Completed" : "In progress") + "</p>"
        + "<p class='library-meta'>Last opened: " + escapeHtml(lastSeen) + "</p>"
        + "</article>";
    }).join("");
  }

  function formatLastAccessed(ts) {
    if (!ts) return "Recently";
    try {
      const date = ts.toDate ? ts.toDate() : new Date(ts);
      if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Recently";
      return date.toLocaleString();
    } catch (e) {
      return "Recently";
    }
  }

  async function loadAssessmentLibrary() {
    if (!state.user || !elements.assessmentLibraryList) return;

    // Uniform skeleton + 60s cache
    const cachedLib = lessonRestoreCache();
    if (cachedLib && Array.isArray(cachedLib.items)) {
      setAssessmentLibraryState(cachedLib.items);
      if (elements.assessmentLibraryEmpty) elements.assessmentLibraryEmpty.style.display = "none";
    } else {
      // skeleton
      elements.assessmentLibraryList.innerHTML = '<div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div>'.repeat(3);
      if (elements.assessmentLibraryEmpty) {
        elements.assessmentLibraryEmpty.style.display = "block";
        elements.assessmentLibraryEmpty.textContent = "Loading your lesson library...";
      }
    }

    try {
      const { data: rows, error } = await window.supabase
        .from("lesson_progress")
        .select("*")
        .eq("student_id", state.user.uid)
        .order("last_accessed_at", { ascending: false })
        .limit(24);

      if (error) throw error;

      if (!rows || !rows.length) {
        setAssessmentLibraryState([]);
        if (elements.assessmentLibraryEmpty) {
          elements.assessmentLibraryEmpty.textContent = "No lesson attempts yet. Join a lesson using a code to begin.";
        }
        return;
      }

      const items = rows.map(function (row) {
        return {
          lessonId: String(row.lesson_id || ""),
          lessonTitle: String(row.lesson_title || "Untitled Lesson"),
          progressPercent: Number(row.progress_percent || 0) || 0,
          completed: Boolean(row.completed),
          lastAccessed: row.last_accessed_at || null,
          lastAccessedLabel: formatLastAccessed(row.last_accessed_at)
        };
      }).filter(function (item) {
        return Boolean(item.lessonId);
      });

      setAssessmentLibraryState(items);
      lessonSaveCache({ items: items });
    } catch (error) {
      console.error("Unable to load lesson library:", error);
      setAssessmentLibraryState([]);
      if (elements.assessmentLibraryEmpty) {
        elements.assessmentLibraryEmpty.textContent = "Unable to load lesson library right now.";
      }
    }
  }

  async function startLessonSession(lesson, message) {
    if (!lesson) return;

    state.lesson = lesson;
    state.currentSectionIndex = clampToStep(0);
    state.sectionChecks = {};
    state.xp = 0;
    state.streak = 0;
    state.solvedCount = 0;
    state.lastUnlockedIndex = -1;
    state.justUnlockedIndex = -1;
    state.lessonCompleted = false;
    state.completionModalShown = false;
    closeLessonCompleteModal();

    await ensureLessonAttempt();
    await loadSavedProgress();
    state.currentSectionIndex = clampToStep(state.currentSectionIndex);
    await saveProgress(state.lessonCompleted);
    renderLesson();
    resolveLessonAuthorName().catch(function () {});
    setJoinFeedback(message || "Lesson joined successfully.", "success");
  }

  async function resumeLessonById(lessonId) {
    const lesson = await findLessonById(lessonId);
    if (!lesson) {
      setJoinFeedback("This lesson is no longer available.", "error");
      return;
    }
    await startLessonSession(lesson, "Lesson resumed from your library.");
  }

  function getStudentDisplayName() {
    const profile = state.userData || {};
    const full = [profile.firstname, profile.lastname].filter(Boolean).join(" ").trim();
    return full || (state.user && state.user.email ? state.user.email.split("@")[0] : "Student");
  }

  function getStudentEmail() {
    return (state.user && state.user.email) || "";
  }

  function buildAttemptAnswers() {
    // Build the per-challenge answers object the teacher review page reads:
    // { [content_id]: { prompt, answer, points, earnedPoints } }
    const answers = {};
    (state.lesson && state.lesson.sections || []).forEach(function (section) {
      if (!section || !section.content_id) return;
      const interaction = section.interaction || { type: "none" };
      if (!interaction || String(interaction.type || "none") === "none") return;

      const check = (state.sectionChecks || {})[section.content_id] || {};
      const answered = String(check.lastAnswer || "");
      answers[section.content_id] = {
        prompt: String(interaction.prompt || section.title || "Challenge"),
        answer: answered,
        points: 1,
        earnedPoints: check.solved ? 1 : 0
      };
    });
    return answers;
  }

  function countChallenges() {
    return (state.lesson && state.lesson.sections || []).filter(function (section) {
      return section && section.interaction && String(section.interaction.type || "none") !== "none";
    }).length;
  }

  async function ensureLessonAttempt() {
    if (!state.lesson || !state.user) return;
    if (isTeacherPreview()) { state.attemptId = "preview"; return; }

    const payload = {
      lesson_id: state.lesson.id,
      lesson_title: state.lesson.title,
      user_id: state.user.uid,
      student_name: getStudentDisplayName(),
      user_email: getStudentEmail(),
      created_by_uid: state.lesson.authorUid || null,
      status: "in_progress",
      started_at: new Date().toISOString()
    };

    const { data, error } = await window.supabase
      .from("lesson_attempts")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw error;

    state.attemptId = data.id;
  }

  async function saveProgress(completed) {
    if (!state.lesson || !state.user) return;
    if (isTeacherPreview()) return;

    const sections = state.lesson.sections || [];
    const total = sections.length || 1;
    const current = Math.min(total - 1, Math.max(0, state.currentSectionIndex));
    const progressPercent = lessonProgressPercent();
    const currentSection = sections[current] || null;

    // Columns the lesson hub reads live on the row; resume state (section
    // checks, gamification, current position) is kept in progress_data JSON.
    const rowData = {
      student_id: state.user.uid,
      lesson_id: state.lesson.id,
      lesson_title: state.lesson.title,
      progress_percent: progressPercent,
      completed: Boolean(completed),
      last_accessed_at: new Date().toISOString(),
      progress_data: {
        current_content_id: currentSection ? currentSection.content_id : "",
        section_checks: state.sectionChecks || {},
        gamification: {
          xp: state.xp,
          streak: state.streak,
          solvedCount: state.solvedCount
        }
      }
    };
    // The revision this completion was earned against (migration 042): lets the
    // teacher roster tell "finished" from "finished an older version". Writing it
    // never clears or moves progress — only an explicit reset does that.
    if (state.lesson.content_hash) rowData.content_hash = state.lesson.content_hash;

    if (state.progressRowId) {
      const { error } = await window.supabase
        .from("lesson_progress")
        .update(rowData)
        .eq("id", state.progressRowId);
      if (error) throw error;
    } else {
      const { data, error } = await window.supabase
        .from("lesson_progress")
        .upsert(rowData, { onConflict: "student_id,lesson_id" })
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (data && data.id) state.progressRowId = data.id;
    }

    showSaveToast();
  }

  async function loadSavedProgress() {
    if (!state.lesson || !state.user) return;
    if (isTeacherPreview()) return;

    const { data: row, error } = await window.supabase
      .from("lesson_progress")
      .select("*")
      .eq("student_id", state.user.uid)
      .eq("lesson_id", state.lesson.id)
      .maybeSingle();
    if (error || !row) return;

    state.progressRowId = row.id;
    const payload = row.progress_data || {};
    const data = {
      section_checks: payload.section_checks,
      gamification: payload.gamification || {},
      completed: row.completed,
      current_content_id: payload.current_content_id
    };
    const checks = data.section_checks;
    const game = data.gamification || {};

    if (checks && typeof checks === "object") {
      state.sectionChecks = checks;
    }

    state.lessonCompleted = Boolean(data.completed);
    state.completionModalShown = Boolean(data.completed);

    state.xp = Number(game.xp || 0) || 0;
    state.streak = Number(game.streak || 0) || 0;
    state.solvedCount = Number(game.solvedCount || 0) || 0;

    const sections = (state.lesson && state.lesson.sections) || [];
    const currentContentId = String(data.current_content_id || "");
    if (currentContentId && sections.length) {
      const idx = sections.findIndex(function (item) { return item.content_id === currentContentId; });
      if (idx >= 0) {
        state.currentSectionIndex = idx;
      }
    }
  }

  function renderLesson() {
    if (!state.lesson) return;

    elements.lessonWorkspace.classList.remove("hidden");
    if (elements.currentLessonLabel) {
      elements.currentLessonLabel.textContent = "Now taking: " + String(state.lesson.title || "Lesson");
    }
    elements.lessonTitleSide.textContent = state.lesson.title;
    elements.lessonMeta.textContent = "Author: " + state.lesson.authorName;

    updateGamificationChips();
    renderLessonPath();
    renderSection();
  }

  // The lesson row often stores only the author's email. Prefer the profile's
  // first/last name so the byline reads as a person, not an address. Uses the
  // same resolver the class pages use, so a name that shows there shows here.
  async function resolveLessonAuthorName() {
    if (!state.lesson) return;
    const current = String(state.lesson.authorName || "");
    if (!current || current.indexOf("@") === -1) return;
    const uid = String(state.lesson.authorUid || "");
    const email = String(state.lesson.authorEmail || current);
    let name = "";
    try {
      if (uid && window.AssemblyLabSections && typeof window.AssemblyLabSections.profileNames === "function") {
        const map = await window.AssemblyLabSections.profileNames([uid]);
        name = String((map && map[uid]) || "");
      } else if (uid) {
        const { data } = await window.supabase
          .from("user_profiles")
          .select("firstname,lastname")
          .eq("id", uid)
          .maybeSingle();
        name = data ? String(((data.firstname || "") + " " + (data.lastname || "")).trim()) : "";
      }
      // Lessons authored before created_by was recorded only carry the email.
      if ((!name || name.indexOf("@") !== -1) && email) {
        const { data } = await window.supabase
          .from("user_profiles")
          .select("firstname,lastname")
          .ilike("email", email)
          .maybeSingle();
        name = data ? String(((data.firstname || "") + " " + (data.lastname || "")).trim()) : name;
      }
    } catch (e) {
      name = name || "";
    }
    if (!name || name.indexOf("@") !== -1) return;
    state.lesson.authorName = name;
    if (elements.lessonMeta) elements.lessonMeta.textContent = "Author: " + name;
  }

  /* The left pane is the reading pane: it shows lesson material, never the
     question. When the current step is a question, the material it tests is the
     nearest preceding concept, so that is shown instead — otherwise the same
     question would appear twice, once on each side of the split. */
  function renderLessonMaterial(sections, index) {
    if (!elements.sectionBody) return;
    var current = sections[index] || {};
    var isQuestion = String((current.interaction && current.interaction.type) || "none") !== "none";
    var text = String(current.content || "");
    var from = "";

    if (isQuestion) {
      for (var i = index - 1; i >= 0; i -= 1) {
        var prev = sections[i] || {};
        var kind = String((prev.interaction && prev.interaction.type) || "none");
        if (kind === "none" && String(prev.content || "").trim()) {
          text = String(prev.content || "");
          from = String(prev.title || "");
          break;
        }
      }
      if (!from) text = "Answer this step's question on the right to continue.";
    }

    elements.sectionBody.textContent = text;
    var label = document.getElementById("readingFromLabel");
    if (label) {
      label.textContent = from ? "Reading: " + from : "";
      label.hidden = !from;
    }
  }

  function renderSection() {
    const sections = state.lesson.sections || [];
    if (!sections.length) {
      elements.sectionTitle.textContent = "No sections";
      elements.sectionBody.textContent = "This lesson has no content sections yet.";
      elements.sectionPosition.textContent = "Section 0 of 0";
      elements.lessonProgressFill.style.width = "0%";
      elements.lessonProgressText.textContent = "0% complete";
      return;
    }

    state.currentSectionIndex = Math.max(0, Math.min(state.currentSectionIndex, sections.length - 1));
    state.currentSectionIndex = clampToStep(state.currentSectionIndex);
    const section = sections[state.currentSectionIndex];

    elements.sectionTitle.textContent = section.title;
    if (elements.sectionBloom) elements.sectionBloom.style.display = "none";
    elements.sectionPosition.textContent = "Section " + stepPosition(state.currentSectionIndex) + " of " + stepIndices().length;
    renderLessonMaterial(sections, state.currentSectionIndex);
    updateSessionIndicators(section, sections.length);

    refreshProgressBar();
    updateStartGate();

    const steps = stepIndices();
    const stepPos = steps.indexOf(state.currentSectionIndex);
    elements.prevSectionBtn.disabled = stepPos <= 0;
    elements.nextSectionBtn.disabled = stepPos === -1 || stepPos >= steps.length - 1;

    // make Next the prominent primary CTA when enabled
    if (elements.nextSectionBtn) {
      if (elements.nextSectionBtn.disabled) {
        elements.nextSectionBtn.className = 'ghost-btn';
      } else {
        elements.nextSectionBtn.className = 'solid-btn primary';
      }
    }

    renderChallenge(section);
    renderLessonPath();

    if (elements.sectionTitle && typeof elements.sectionTitle.focus === "function") {
      try { elements.sectionTitle.focus({ preventScroll: true }); } catch (e) {}
    }

    // Preserve an already-completed lesson: saving with `false` here used to
    // clobber completion, so reopening a finished lesson marked it unfinished.
    saveProgress(state.lessonCompleted).catch(function () {
      // Ignore background save failures.
    });

    // Resuming a lesson whose challenges are all solved (e.g. a completion that
    // an earlier visit reset) should settle the lesson back to complete, not
    // merely when the last step happens to be on screen.
    if (!state.lessonCompleted && isLessonFullyResolved()) {
      maybeAutoCompleteLesson().catch(function () {
        // Ignore background auto-complete failures.
      });
    }
  }

  async function checkCurrentChallenge() {
    if (!state.lesson) return;
    const section = state.lesson.sections[state.currentSectionIndex];
    if (!section || !hasInteractiveChallenge(section)) return;

    const wasSolved = isSectionSolved(section);
    const solved = evaluateChallenge(section);
    markSectionAttempt(section, solved);

    if (solved) {
      setChallengeFeedback("Correct. You can continue to the next step.", "success");
      elements.nextSectionBtn.disabled = state.currentSectionIndex >= (state.lesson.sections.length - 1);
    } else {
      setChallengeFeedback("Not yet. Try again and watch the code/flags carefully.", "error");
    }

    renderLessonPath();
    if (solved && !wasSolved) {
      // Step unlocked - simple state change only
    }
    refreshProgressBar();
    await saveProgress(state.lessonCompleted);

    if (isLastStep() && solved && !state.lessonCompleted) {
      await maybeAutoCompleteLesson();
    }
  }

  function openLessonCompleteModal() {
    if (elements.lessonCompleteCopy) {
      elements.lessonCompleteCopy.textContent = "You completed " + String((state.lesson && state.lesson.title) || "this lesson") + ". Go back to the hub or retake it right away.";
    }
    if (elements.lessonCompleteOverlay) {
      elements.lessonCompleteOverlay._opener = document.activeElement;
      elements.lessonCompleteOverlay.classList.add("is-open");
    }
    if (elements.completeBackToHubBtn) {
      elements.completeBackToHubBtn.focus();
    }
  }

  function trapCompleteModalKeys(event) {
    if (!elements.lessonCompleteOverlay || !elements.lessonCompleteOverlay.classList.contains("is-open")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeLessonCompleteModal();
      return;
    }
    if (event.key !== "Tab") return;
    var focusables = elements.lessonCompleteOverlay.querySelectorAll("button, textarea, input, [href]");
    var list = Array.prototype.filter.call(focusables, function (el) { return !el.disabled; });
    if (!list.length) return;
    var first = list[0];
    var last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function maybeAutoCompleteLesson() {
    if (!state.lesson || !state.attemptId) return;
    if (state.lessonCompleted) return;
    if (!isLessonFullyResolved()) return;
    await markLessonComplete({ autoTriggered: true });
  }


  async function markLessonComplete(options) {
    options = options || {};
    if (!state.lesson || !state.attemptId) return;

    const unresolved = (state.lesson.sections || []).some(function (section) {
      return hasInteractiveChallenge(section) && !isSectionSolved(section);
    });

    if (unresolved) {
      setJoinFeedback("Finish all micro-challenges before marking the lesson complete.", "error");
      return;
    }

    try {
      await saveProgress(true);

      if (isTeacherPreview()) {
        state.lessonCompleted = true;
        refreshProgressBar();
        updateStartGate();
        setJoinFeedback("Preview complete — nothing was saved.", "success");
        if (!state.completionModalShown || options.autoTriggered) {
          openLessonCompleteModal();
          state.completionModalShown = true;
        }
        return;
      }

      // Move the attempt to pending_review and attach per-challenge answers
      // so the attempt appears in the teacher's review queue with data.
      const answers = buildAttemptAnswers();
      const challenges = countChallenges();
      const solvedCount = Object.keys(answers).filter(function (key) {
        return answers[key].earnedPoints > 0;
      }).length;

      const { error: updateError } = await window.supabase
        .from("lesson_attempts")
        .update({
          completed_at: new Date().toISOString(),
          status: "pending_review",
          answers: answers,
          earnedPoints: solvedCount,
          percent: challenges > 0 ? Math.round((solvedCount / challenges) * 100) : 100
        })
        .eq("id", state.attemptId);
      if (updateError) throw updateError;

      state.lessonCompleted = true;
      refreshProgressBar();
      updateStartGate();
      setJoinFeedback("Lesson complete. Excellent work, keep your streak alive.", "success");
      if (!state.completionModalShown || options.autoTriggered) {
        openLessonCompleteModal();
        state.completionModalShown = true;
      }
    } catch (error) {
      console.error("Unable to mark lesson complete:", error);
      setJoinFeedback("Unable to complete lesson right now.", "error");
    }
  }

  function closeLessonCompleteModal() {
    if (elements.lessonCompleteOverlay) {
      elements.lessonCompleteOverlay.classList.remove("is-open");
      var opener = elements.lessonCompleteOverlay._opener;
      elements.lessonCompleteOverlay._opener = null;
      if (opener && typeof opener.focus === "function") {
        try { opener.focus(); } catch (e) {}
      }
    }
  }

  function returnToLessonHub() {
    try {
      const q = new URLSearchParams(window.location.search);
      const isPreview = q.get("preview") === "teacher";
      const sid = (q.get("seriesId") || "").trim();
      if (isPreview && sid) { window.location.href = "series-take.html?seriesId=" + encodeURIComponent(sid) + "&preview=teacher"; return; }
      if (isPreview) { window.location.href = "teacherLesson.html"; return; }
      if (sid) { window.location.href = "series-take.html?seriesId=" + encodeURIComponent(sid); return; }
    } catch (e) {}
    window.location.href = "studentLesson.html";
  }

  async function retakeCurrentLesson() {
    if (!state.lesson || !state.user) {
      closeLessonCompleteModal();
      return;
    }

    const sections = state.lesson.sections || [];
    const freshChecks = {};
    sections.forEach(function (section) {
      if (!section || !section.content_id) return;
      freshChecks[section.content_id] = { solved: false, attempts: 0 };
    });

    state.currentSectionIndex = 0;
    state.sectionChecks = freshChecks;
    state.xp = 0;
    state.streak = 0;
    state.solvedCount = 0;
    state.lastUnlockedIndex = -1;
    state.justUnlockedIndex = -1;
    state.lessonCompleted = false;
    state.completionModalShown = false;
    state.gateDismissed = false;
    closeLessonCompleteModal();
    updateGamificationChips();
    renderSection();
    setJoinFeedback(isTeacherPreview() ? "Preview restarted — nothing is saved." : "Retake started. Good luck.", "success");

    if (state.attemptId && !isTeacherPreview()) {
      const { error } = await window.supabase
        .from("lesson_attempts")
        .update({
          completed_at: null,
          retake_started_at: new Date().toISOString(),
          status: "in_progress",
          answers: {},
          earnedPoints: 0,
          percent: 0
        })
        .eq("id", state.attemptId);
      if (error) {
        console.warn("Unable to reset attempt for retake:", error);
      }
    }

    await saveProgress(false);
    await loadAssessmentLibrary();
  }

  function applyPrefilledCode() {
    const params = new URLSearchParams(window.location.search);
    const lessonId = String(params.get("lessonId") || "").trim();
    if (lessonId) {
      resumeLessonById(lessonId).catch(function () {
        setJoinFeedback("Unable to resume lesson right now.", "error");
      });
      return;
    }

    // No ?code= hand-off: lessons open by id (see findLessonById).
  }

  function toggleFocusMode() {
    const isEnabled = document.body.classList.toggle("lesson-focus");
    if (elements.focusModeBtn) {
      elements.focusModeBtn.textContent = isEnabled ? "Exit Focus" : "Focus Mode";
    }
    if (isEnabled && elements.sectionTitle && typeof elements.sectionTitle.focus === "function") {
      try { elements.sectionTitle.focus(); } catch (e) {}
    }
  }

  function toggleShortcutPanel() {
    if (!elements.shortcutPanel) return;
    const open = elements.shortcutPanel.classList.toggle("is-open");
    elements.shortcutPanel.setAttribute("aria-hidden", open ? "false" : "true");
    if (elements.shortcutHintBtn) {
      elements.shortcutHintBtn.setAttribute("aria-expanded", open ? "true" : "false");
    }
  }

  function shortcutsEnabled() {
    try {
      return localStorage.getItem("lessonShortcutsEnabled") !== "0";
    } catch (e) {
      return true;
    }
  }

  function handleLessonShortcuts(event) {
    if (!state.lesson) return;
    if (!shortcutsEnabled()) return;

    const tag = (event.target && event.target.tagName) ? event.target.tagName.toLowerCase() : "";
    const isTyping = tag === "input" || tag === "textarea" || tag === "select" || (event.target && event.target.isContentEditable);
    if (isTyping) return;

    const key = String(event.key || "").toLowerCase();
    if (!key) return;

    if (key === "n") {
      event.preventDefault();
      if (!elements.nextSectionBtn.disabled) elements.nextSectionBtn.click();
      return;
    }

    if (key === "p") {
      event.preventDefault();
      if (!elements.prevSectionBtn.disabled) elements.prevSectionBtn.click();
      return;
    }

    if (key === "c") {
      event.preventDefault();
      if (!elements.checkChallengeBtn.disabled) elements.checkChallengeBtn.click();
      return;
    }

    if (key === "f") {
      event.preventDefault();
      toggleFocusMode();
      return;
    }
  }

  function attachEvents() {
    if (elements.refreshLibraryBtn) {
      elements.refreshLibraryBtn.addEventListener("click", function () {
        loadAssessmentLibrary().catch(function () {
          setJoinFeedback("Unable to refresh library right now.", "error");
        });
      });
    }
    elements.nextSectionBtn.addEventListener("click", function () {
      if (!state.lesson) return;
      moveStep(1);
    });
    elements.prevSectionBtn.addEventListener("click", function () {
      if (!state.lesson) return;
      moveStep(-1);
    });
    if (elements.completeLessonBtn) {
      elements.completeLessonBtn.addEventListener("click", markLessonComplete);
    }
    if (elements.backToLessonHubBtn) {
      elements.backToLessonHubBtn.addEventListener("click", returnToLessonHub);
    }
    if (elements.topBackToHubBtn) {
      elements.topBackToHubBtn.addEventListener("click", returnToLessonHub);
    }
    if (elements.focusModeBtn) {
      elements.focusModeBtn.addEventListener("click", toggleFocusMode);
    }
    if (elements.shortcutHintBtn) {
      elements.shortcutHintBtn.addEventListener("click", toggleShortcutPanel);
      elements.shortcutHintBtn.setAttribute("aria-expanded", "false");
    }
    var shortcutToggle = document.getElementById("shortcutToggle");
    if (shortcutToggle) {
      try {
        shortcutToggle.checked = localStorage.getItem("lessonShortcutsEnabled") !== "0";
      } catch (e) {}
      shortcutToggle.addEventListener("change", function () {
        try {
          localStorage.setItem("lessonShortcutsEnabled", shortcutToggle.checked ? "1" : "0");
        } catch (e) {}
      });
    }
    document.addEventListener("keydown", trapCompleteModalKeys);
    if (elements.doStartBtn) {
      elements.doStartBtn.addEventListener("click", function () {
        state.gateDismissed = true;
        updateStartGate();
        var box = elements.challengeBox;
        var target = box && box.querySelector("#challengePrompt");
        if (target) {
          target.setAttribute("tabindex", "-1");
          try { target.focus({ preventScroll: true }); } catch (e) {}
        }
      });
    }
    elements.checkChallengeBtn.addEventListener("click", function () {
      checkCurrentChallenge().catch(function () {
        setChallengeFeedback("Unable to validate answer right now.", "error");
      });
    });

    // The numbered step list is optional: the session page renders without it,
    // and this listener must not be bound to a missing container.
    if (elements.lessonPathList) {
      elements.lessonPathList.addEventListener("click", function (event) {
        const button = event.target.closest("button[data-path-index]");
        if (!button || !state.lesson) return;

        const index = Number(button.getAttribute("data-path-index"));
        const maxUnlockedIndex = getMaxUnlockedIndex();
        if (Number.isNaN(index) || index < 0 || index > maxUnlockedIndex) return;

        state.currentSectionIndex = index;
        renderSection();
      });
    }

    if (elements.assessmentLibraryList) {
      elements.assessmentLibraryList.addEventListener("click", function (event) {
        const button = event.target.closest("button[data-resume-lesson-id]");
        if (!button) return;
        const lessonId = String(button.getAttribute("data-resume-lesson-id") || "").trim();
        if (!lessonId) return;
        resumeLessonById(lessonId).catch(function () {
          setJoinFeedback("Unable to resume lesson right now.", "error");
        });
      });
    }

    if (elements.completeBackToHubBtn) {
      elements.completeBackToHubBtn.addEventListener("click", returnToLessonHub);
    }

    if (elements.completeRetakeBtn) {
      elements.completeRetakeBtn.addEventListener("click", function () {
        retakeCurrentLesson().catch(function () {
          setJoinFeedback("Unable to start retake right now.", "error");
        });
      });
    }

    if (elements.lessonCompleteOverlay) {
      elements.lessonCompleteOverlay.addEventListener("click", function (event) {
        if (event.target === elements.lessonCompleteOverlay) {
          closeLessonCompleteModal();
        }
      });
    }

    document.addEventListener("keydown", handleLessonShortcuts);
  }

  async function initializeForStudent(user) {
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
    var role = String(userData.role || "student").trim().toLowerCase();
    var activeWorkspace = (window.AssemblyLabWorkspace && typeof window.AssemblyLabWorkspace.getActive === "function")
      ? window.AssemblyLabWorkspace.getActive(role)
      : String(localStorage.getItem("assemblyLabActiveWorkspace") || "student").trim().toLowerCase();
    var isApprovedTeacher = (role === "professor" || role === "teacher") && userData.approved !== false;
    var teacherPreview = isTeacherPreview();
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
    attachEvents();
    // If the page was opened with a code or lessonId in the URL, start the join check
    // before loading the (non-critical) assessment library so the user sees the
    // checking/loading UI immediately instead of a blank workspace.
    applyPrefilledCode();
    if (teacherPreview) return;
    await loadAssessmentLibrary();
  }

  if (!window.supabase) {
    setJoinFeedback("Unable to connect. Please refresh the page.", "error");
  } else {
    window.supabase.auth.getSession().then(function (result) {
      const session = result && result.data && result.data.session;
      const user = session && session.user;
      if (!user) {
        window.location.href = "login.html";
        return;
      }

      return initializeForStudent(user).catch(function (error) {
        console.error("Student lesson initialize error:", error);
        setJoinFeedback(error.message || "Unable to initialize lesson module.", "error");
      });
    });
  }
})();
