(function () {
  const elements = {
    lessonCodeInput: document.getElementById("lessonCodeInput"),
    joinLessonBtn: document.getElementById("joinLessonBtn"),
    joinFeedback: document.getElementById("joinFeedback"),
    librarySearchInput: document.getElementById("librarySearchInput"),
    libraryFilterSelect: document.getElementById("libraryFilterSelect"),
    pinnedContinueCard: document.getElementById("pinnedContinueCard"),
    pinnedContinueTitle: document.getElementById("pinnedContinueTitle"),
    pinnedContinueMeta: document.getElementById("pinnedContinueMeta"),
    pinnedContinueBtn: document.getElementById("pinnedContinueBtn"),
    refreshLibraryBtn: document.getElementById("refreshLibraryBtn"),
    assessmentLibraryList: document.getElementById("assessmentLibraryList"),
    assessmentLibraryEmpty: document.getElementById("assessmentLibraryEmpty")
  };

  const state = {
    user: null,
    libraryItems: [],
    pinnedLessonId: "",
    checkingCode: false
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
        + ".lesson-join-loading-card { min-width: 240px; max-width: 92vw; border-radius: 14px; border: 1px solid #cbd5e1; background: #ffffff; color: #0f172a; box-shadow: 0 18px 40px rgba(15, 23, 42, 0.22); padding: 14px 16px; display: flex; align-items: center; gap: 10px; }"
        + ".lesson-join-loading-spinner { width: 18px; height: 18px; border-radius: 999px; border: 2px solid #cbd5e1; border-top-color: #2563eb; animation: lesson-join-spin 0.8s linear infinite; flex: 0 0 auto; }"
        + ".lesson-join-loading-text { font-size: 13px; font-weight: 700; color: #334155; }"
        + "@keyframes lesson-join-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }";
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

    if (label) {
      const t = overlay.querySelector("#lessonJoinLoadingText");
      if (t) t.textContent = String(label);
    }

    if (isLoading) {
      overlay.classList.remove("hidden");
      if (elements.joinLessonBtn) elements.joinLessonBtn.disabled = true;
    } else {
      overlay.classList.add("hidden");
      if (elements.joinLessonBtn) elements.joinLessonBtn.disabled = false;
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
        + ".lesson-join-error-card { width: min(460px, 100%); border-radius: 16px; border: 1px solid #fecaca; background: #ffffff; box-shadow: 0 20px 45px rgba(15, 23, 42, 0.24); overflow: hidden; }"
        + ".lesson-join-error-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; background: #fff1f2; border-bottom: 1px solid #fecdd3; }"
        + ".lesson-join-error-icon { width: 26px; height: 26px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-weight: 900; color: #ffffff; background: #e11d48; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif; }"
        + ".lesson-join-error-title { margin: 0; color: #9f1239; font-size: 15px; font-weight: 800; line-height: 1.2; }"
        + ".lesson-join-error-body { padding: 14px 16px; color: #334155; font-size: 14px; line-height: 1.45; }"
        + ".lesson-join-error-actions { display: flex; justify-content: flex-end; padding: 0 16px 14px; }"
        + ".lesson-join-error-btn { border: 1px solid #e11d48; background: #e11d48; color: #ffffff; border-radius: 10px; padding: 8px 14px; font-size: 13px; font-weight: 700; cursor: pointer; }";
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

    setLessonJoinLoading(false);
    modal._lastActiveElement = document.activeElement;
    modal.classList.remove("hidden");
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");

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
          // Modal failed to display (aggressive blockers aside, this should
          // not happen) — surface the message inline instead of alert().
          setJoinFeedback(reasonText, "error");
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

  function formatLastAccessed(ts) {
    if (!ts) return "Recently";
    try {
      const date = new Date(ts);
      if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "Recently";
      return date.toLocaleString([], {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return "Recently";
    }
  }

  function setEmptyState(title, desc) {
    var titleEl = document.getElementById("libraryEmptyTitle");
    var descEl = document.getElementById("libraryEmptyDesc");
    if (titleEl) titleEl.textContent = title || "No Lessons Found";
    if (descEl) descEl.textContent = desc || "";
    // Fallback for legacy plain-text empty container.
    if (!titleEl && !descEl && elements.assessmentLibraryEmpty) {
      elements.assessmentLibraryEmpty.textContent = (title ? title + " " : "") + (desc || "");
    }
  }

  function showEmpty() {
    if (!elements.assessmentLibraryEmpty) return;
    elements.assessmentLibraryEmpty.classList.remove("hidden");
    elements.assessmentLibraryEmpty.style.display = "";
  }

  function hideEmpty() {
    if (!elements.assessmentLibraryEmpty) return;
    elements.assessmentLibraryEmpty.classList.add("hidden");
    elements.assessmentLibraryEmpty.style.display = "";
  }

  function updateLibraryCount(filteredCount) {
    var badge = document.getElementById("libraryCountBadge");
    if (!badge) return;
    var total = state.libraryItems.length;
    if (!total) {
      badge.textContent = "0 lessons";
      return;
    }
    var shown = (typeof filteredCount === "number") ? filteredCount : total;
    var unit = total === 1 ? " lesson" : " lessons";
    badge.textContent = shown === total
      ? total + unit
      : shown + " of " + total + unit;
  }

  function lessonStatus(item, progress) {
    if (item.completed) return { label: "Completed", cls: "completed" };
    if (progress <= 0) return { label: "New", cls: "new" };
    return { label: "In Progress", cls: "progress" };
  }

  function lessonDescription(item) {
    if (item.completed) return "Lesson completed — review anytime to reinforce your skills.";
    if ((Number(item.progressPercent || 0) || 0) > 0) return "Pick up right where you left off and keep building your skills.";
    return "Start this lesson to track progress and earn XP.";
  }

  function stableCoverIndex(key) {
    const s = String(key || "");
    let h = 0;
    for (let i = 0; i < s.length; i += 1) {
      h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    }
    return Math.abs(h) % 4;
  }

  function renderLibrary(items) {
    if (!elements.assessmentLibraryList || !elements.assessmentLibraryEmpty) return;

    updateLibraryCount(items.length);

    if (!items.length) {
      elements.assessmentLibraryList.innerHTML = "";
      const hasAny = state.libraryItems.length > 0;
      if (hasAny) {
        setEmptyState("No Lessons Found", "No lessons match your current search or filter. Try a different keyword or clear your filters.");
      } else {
        setEmptyState("No Lessons Found", "Join a lesson using a code from your teacher above to begin your learning journey.");
      }
      showEmpty();
      return;
    }

    hideEmpty();
    elements.assessmentLibraryList.innerHTML = items.map(function (item) {
      const progress = Math.max(0, Math.min(100, Math.round(Number(item.progressPercent || 0) || 0)));
      const status = lessonStatus(item, progress);
      const xp = Number(item.xp || 0) || 0;
      const cover = "cover-" + stableCoverIndex(item.lessonId || item.lessonTitle);
      const cta = item.completed ? "Review Lesson" : (progress > 0 ? "Continue Lesson" : "Start Lesson");
      return ""
        + "<article class='library-card'>"
        + "<div class='card-cover " + cover + "'>"
        + "<span class='cover-icon'><i class='fa-solid fa-book-open' aria-hidden='true'></i></span>"
        + "<span class='cover-xp'><i class='fa-solid fa-bolt' aria-hidden='true'></i> +" + xp + " XP</span>"
        + "<span class='status-badge " + status.cls + "'>" + status.label + "</span>"
        + "</div>"
        + "<div class='card-body'>"
        + "<h4 class='library-title'>" + escHubHtml(item.lessonTitle || "Untitled Lesson") + "</h4>"
        + "<p class='library-desc'>" + escHubHtml(lessonDescription(item)) + "</p>"
        + "<div class='progress-row'><span>" + progress + "% completed</span><span>" + (item.completed ? "Done" : "In progress") + "</span></div>"
        + "<div class='library-progress-track'><span class='library-progress-fill' style='width:" + progress + "%'></span></div>"
        + "<p class='library-meta'>"
        + "<span><i class='fa-regular fa-clock' aria-hidden='true'></i> Self-paced</span>"
        + "<span><i class='fa-solid fa-bolt' aria-hidden='true'></i> +" + xp + " XP</span>"
        + "<span><i class='fa-regular fa-calendar' aria-hidden='true'></i> " + escHubHtml(item.lastAccessedLabel || "Recently") + "</span>"
        + "</p>"
        + "<button type='button' class='continue-btn' data-lesson-id='" + escHubHtml(item.lessonId || "") + "'>" + cta + " <i class='fa-solid fa-arrow-right' aria-hidden='true'></i></button>"
        + "</div>"
        + "</article>";
    }).join("");
  }

  function escHubHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getFilteredItems() {
    const query = String((elements.librarySearchInput && elements.librarySearchInput.value) || "").trim().toLowerCase();
    const filter = String((elements.libraryFilterSelect && elements.libraryFilterSelect.value) || "all");

    return state.libraryItems.filter(function (item) {
      const title = String(item.lessonTitle || "").toLowerCase();
      if (query && title.indexOf(query) === -1) return false;
      if (filter === "completed" && !item.completed) return false;
      if (filter === "in-progress" && (item.completed || (Number(item.progressPercent || 0) || 0) <= 0)) return false;
      return true;
    });
  }

  function renderFilteredLibrary() {
    renderLibrary(getFilteredItems());
  }

  function setStatText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /* Hero pill + highlight cards from real progress rows (XP is summed from
     each row's progress_data.gamification payload). */
  function renderStats() {
    const items = state.libraryItems;
    const completed = items.filter(function (item) { return item.completed; }).length;
    const inProgress = items.length - completed;
    const xp = items.reduce(function (sum, item) { return sum + (Number(item.xp || 0) || 0); }, 0);
    setStatText("heroPill", !items.length ? "Join your first lesson" : (inProgress ? inProgress + " in progress" : "All caught up"));
    setStatText("hlJoined", String(items.length));
    setStatText("hlCompleted", String(completed));
    setStatText("hlInProgress", String(inProgress));
    setStatText("hlXp", String(xp));
  }

  function renderPinnedContinueCard() {
    if (!elements.pinnedContinueCard || !elements.pinnedContinueBtn) return;

    const candidate = state.libraryItems.find(function (item) {
      return !item.completed;
    }) || state.libraryItems[0];

    if (!candidate) {
      state.pinnedLessonId = "";
      elements.pinnedContinueCard.classList.remove("is-visible");
      return;
    }

    state.pinnedLessonId = String(candidate.lessonId || "");
    elements.pinnedContinueTitle.textContent = String(candidate.lessonTitle || "Untitled Lesson");
    elements.pinnedContinueMeta.textContent = candidate.lastAccessedLabel ? "Last opened: " + candidate.lastAccessedLabel : "";
    elements.pinnedContinueCard.classList.add("is-visible");
  }

  async function loadLibrary() {
    if (!state.user || !elements.assessmentLibraryList) return;

    elements.assessmentLibraryList.innerHTML = ""
      + "<div class='skel-card'><span class='skel skel-ln'></span><span class='skel skel-ln' style='width:70%'></span><span class='skel skel-ln' style='width:45%'></span></div>"
      + "<div class='skel-card'><span class='skel skel-ln'></span><span class='skel skel-ln' style='width:60%'></span><span class='skel skel-ln' style='width:40%'></span></div>"
      + "<div class='skel-card'><span class='skel skel-ln'></span><span class='skel skel-ln' style='width:75%'></span><span class='skel skel-ln' style='width:50%'></span></div>";
    hideEmpty();
    updateLibraryCount(0);
    var badgeLoading = document.getElementById("libraryCountBadge");
    if (badgeLoading) badgeLoading.textContent = "Loading…";

    try {
      const { data: progressData, error: progressError } = await window.supabase
        .from("lesson_progress")
        .select("*")
        .eq("student_id", state.user.uid)
        .limit(30)
        .order("last_accessed_at", { ascending: false });

      if (progressError) {
        console.error("Error loading lesson progress:", progressError);
        throw progressError;
      }

      state.libraryItems = (progressData || []).map(function (item) {
        var game = (item.progress_data && item.progress_data.gamification) || {};
        return {
          lessonId: String(item.lesson_id || ""),
          lessonTitle: String(item.lesson_title || "Untitled Lesson"),
          progressPercent: Number(item.progress_percent || 0) || 0,
          completed: Boolean(item.completed),
          xp: Number(game.xp || 0) || 0,
          lastAccessed: item.last_accessed_at || null,
          lastAccessedLabel: formatLastAccessed(item.last_accessed_at)
        };
      }).filter(function (item) {
        return Boolean(item.lessonId);
      });

      renderStats();
      renderFilteredLibrary();
      renderPinnedContinueCard();
    } catch (error) {
      console.error("Unable to load assessment library:", error);
      elements.assessmentLibraryList.innerHTML = "";
      setEmptyState("No Lessons Found", "Unable to load lesson library right now. Please press Refresh to try again.");
      showEmpty();
      updateLibraryCount(0);
      if (elements.pinnedContinueCard) {
        elements.pinnedContinueCard.classList.remove("is-visible");
      }
    }
  }

  async function routeToTakePageByCode() {
    if (state.checkingCode) return;
    const code = String((elements.lessonCodeInput && elements.lessonCodeInput.value) || "").trim().toUpperCase();
    if (!code) {
      setJoinFeedback("Enter a lesson code first.", "error");
      return;
    }

    state.checkingCode = true;
    setLessonJoinLoading(true, "Checking lesson code...");
    setJoinFeedback("Checking lesson code...", "");

    try {
      const { data: lessons, error } = await window.supabase
        .from("lessons")
        .select("*")
        .eq("share_code", code)
        .eq("status", "published")
        .limit(1);

      if (error || !lessons || !lessons.length) {
        notifyLessonJoinFailure("Lesson not found or not published.");
        return;
      }

      const lesson = lessons[0];
      if (lesson.is_active === false) {
        notifyLessonJoinFailure("Lesson not found or not published.");
        return;
      }

      window.location.href = "lesson-take.html?lessonId=" + encodeURIComponent(lesson.id);
    } catch (error) {
      console.error("Unable to validate lesson code:", error);
      notifyLessonJoinFailure("Unable to join lesson right now.");
    } finally {
      state.checkingCode = false;
      setLessonJoinLoading(false);
    }
  }

  function attachEvents() {
    if (elements.joinLessonBtn) {
      elements.joinLessonBtn.addEventListener("click", routeToTakePageByCode);
    }

    if (elements.lessonCodeInput) {
      // Sanitize to 6 uppercase alphanumerics and gate the join button, so
      // incomplete codes can never be submitted.
      const syncJoinButton = function () {
        const code = String(elements.lessonCodeInput.value || "").replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6);
        if (elements.lessonCodeInput.value !== code) elements.lessonCodeInput.value = code;
        const ready = code.length === 6 && !state.checkingCode;
        elements.joinLessonBtn.classList.toggle("active", ready);
        elements.joinLessonBtn.classList.toggle("inactive", !ready);
        elements.joinLessonBtn.disabled = !ready;
      };
      elements.lessonCodeInput.addEventListener("input", syncJoinButton);
      syncJoinButton();
      elements.lessonCodeInput.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
          event.preventDefault();
          if (String(elements.lessonCodeInput.value || "").length === 6) routeToTakePageByCode();
        }
      });
    }

    if (elements.refreshLibraryBtn) {
      elements.refreshLibraryBtn.addEventListener("click", function () {
        loadLibrary();
      });
    }

    if (elements.assessmentLibraryList) {
      elements.assessmentLibraryList.addEventListener("click", function (event) {
        const button = event.target.closest("button[data-lesson-id]");
        if (!button) return;
        const lessonId = String(button.getAttribute("data-lesson-id") || "").trim();
        if (!lessonId) return;
        window.location.href = "lesson-take.html?lessonId=" + encodeURIComponent(lessonId);
      });
    }

    if (elements.librarySearchInput) {
      elements.librarySearchInput.addEventListener("input", renderFilteredLibrary);
    }

    if (elements.libraryFilterSelect) {
      elements.libraryFilterSelect.addEventListener("change", renderFilteredLibrary);
    }

    if (elements.pinnedContinueBtn) {
      elements.pinnedContinueBtn.addEventListener("click", function () {
        if (!state.pinnedLessonId) return;
        window.location.href = "lesson-take.html?lessonId=" + encodeURIComponent(state.pinnedLessonId);
      });
    }
  }

  async function initialize(user) {
    state.user = user.uid ? user : Object.assign({}, user, { uid: user.id });

    const { data: userData, error: userError } = await window.supabase
      .from("user_profiles")
      .select("*")
      .eq("id", state.user.uid)
      .single();

    if (userError || !userData) {
      console.error("User profile not found:", userError);
      setJoinFeedback("User profile not found. Please contact administrator.", "error");
      if (elements.assessmentLibraryList) {
        elements.assessmentLibraryList.innerHTML = "";
      }
      setEmptyState("No Lessons Found", "User profile not found. Please contact administrator.");
      showEmpty();
      updateLibraryCount(0);
      return;
    }

    const role = String(userData.role || "student").toLowerCase();
    // Pending requests and approved teachers using the student workspace can
    // continue to use the student lesson hub.
    var activeWorkspace = String(localStorage.getItem("assemblyLabActiveWorkspace") || "student").trim().toLowerCase();
    var isApprovedTeacher = (role === "professor" || role === "teacher") && userData.approved !== false;
    if (activeWorkspace === "professor" && isApprovedTeacher) {
      window.location.href = "professor-dashboard.html";
      return;
    }
    if (role !== "student" && role !== "teacher_pending" && !isApprovedTeacher) {
      window.location.href = "/";
      return;
    }

    attachEvents();
    await loadLibrary();
  }

  (async function initializeWithSupabase() {
    try {
      const supabaseClient = window.supabase;
      
      if (!supabaseClient) {
        console.error("Lesson hub: supabase client not found");
        setJoinFeedback("Authentication not available. Please refresh.", "error");
        return;
      }

      const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();
      
      if (sessionError || !session || !session.user) {
        console.warn("Lesson hub: no valid session, redirecting to login");
        window.location.href = "login.html";
        return;
      }

      console.log("Lesson hub: initializing with user", session.user.id);
      initialize(session.user).catch(function (error) {
        console.error("Lesson hub initialize error:", error);
        setJoinFeedback(error.message || "Unable to initialize lesson hub.", "error");
      });
    } catch (err) {
      console.error("Lesson hub supabase init error:", err);
      setJoinFeedback("Authentication error. Please try again.", "error");
    }
  })();
})();