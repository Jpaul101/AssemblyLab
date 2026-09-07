(function () {
  const elements = {
    createLessonBtn: document.getElementById("createLessonBtn"),
    totalLessonCount: document.getElementById("totalLessonCount"),
    draftLessonCount: document.getElementById("draftLessonCount"),
    publishedLessonCount: document.getElementById("publishedLessonCount"),
    publicLessonCount: document.getElementById("publicLessonCount"),
    draftLessonList: document.getElementById("draftLessonList"),
    publishedLessonList: document.getElementById("publishedLessonList"),
    archivedLessonList: document.getElementById("archivedLessonList"),
    pendingProgressList: document.getElementById("pendingProgressList"),
    homeActionFeedback: document.getElementById("homeActionFeedback")
  };

  const state = {
    user: null,
    lessons: [],
    series: [],
    pendingProgress: [],
    selected: new Set(),
    selecting: false
  };

  // --- Simple cache for instant first paint (stale-while-revalidate) ---
  const CACHE_KEY = "al_teacher_lesson_cache_v1";
  const CACHE_MAX_AGE = 1000 * 60 * 5; // 5 minutes

  function saveCache() {
    try {
      const payload = {
        lessons: state.lessons,
        series: state.series,
        pendingProgress: state.pendingProgress,
        savedAt: Date.now()
      };
      localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch (e) { /* ignore quota/private mode */ }
  }

  function restoreCacheAndRender() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || !data.savedAt) return;
      if (Date.now() - data.savedAt > CACHE_MAX_AGE) return;
      if (Array.isArray(data.lessons)) state.lessons = data.lessons;
      if (Array.isArray(data.series)) state.series = data.series;
      if (Array.isArray(data.pendingProgress)) state.pendingProgress = data.pendingProgress;
      renderLessonHome(); // instant paint from cache
    } catch (e) { /* ignore corrupt cache */ }
  }

  function escapeHtml(value) {
    var amp = "&" + "amp;";
    var lt = "&" + "lt;";
    var gt = "&" + "gt;";
    var quot = "&" + "quot;";
    var apos = "&#" + "39;";
    return String(value || "")
      .replace(/&/g, amp)
      .replace(/</g, lt)
      .replace(/>/g, gt)
      .replace(/\"/g, quot)
      .replace(/'/g, apos);
  }

  function formatDate(value) {
    if (!value) return "No date";
    try {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "No date";
      return date.toLocaleString([], {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return "No date";
    }
  }

  var lastFeedback = { msg: "", tone: "ok", at: 0 };

  function paintFeedback(message, tone) {
    if (!elements.homeActionFeedback) return;
    elements.homeActionFeedback.textContent = message || "";
    if (message) {
      elements.homeActionFeedback.classList.add("is-visible");
    } else {
      elements.homeActionFeedback.classList.remove("is-visible");
    }
    if (tone === "error") {
      elements.homeActionFeedback.classList.add("error");
    } else {
      elements.homeActionFeedback.classList.remove("error");
    }
  }

  function setActionFeedback(message, tone) {
    try { clearTimeout(window.__alFbTimer); } catch (e) {}
    lastFeedback = { msg: message || "", tone: tone || "ok", at: Date.now() };
    paintFeedback(message, tone);
    if (message) {
      // Auto-dismiss toast so confirmations never linger — but long enough to read.
      window.__alFbTimer = setTimeout(function () {
        lastFeedback = { msg: "", tone: "ok", at: 0 };
        paintFeedback("", "ok");
      }, tone === "error" ? 6000 : 4500);
    }
  }

  function sanitizeIconClass(value) {
    return String(value || "").replace(/[^a-z0-9\- ]/gi, "").trim().slice(0, 60) || "fa-regular fa-folder-open";
  }

  function statusPillClass(status) {
    var s = String(status || "draft").toLowerCase();
    if (s === "published") return "published";
    if (s === "pending" || s === "pending_review" || s === "in_progress") return "pending";
    if (s === "archived") return "archived";
    return "draft";
  }

  function statusPillLabel(status) {
    var s = String(status || "draft").toLowerCase();
    if (s === "pending_review" || s === "in_progress") return "Pending";
    if (!s) return "Draft";
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // ---- Topics-first model: bites live inside their series, only topics publish ----
  function countQuestions(lesson) {
    var content = Array.isArray(lesson.lesson_content) ? lesson.lesson_content : [];
    return content.filter(function (x) {
      return x && x.interaction && String(x.interaction.type || "none") !== "none";
    }).length;
  }

  function biteIssues(lesson) {
    var problems = [];
    var content = Array.isArray(lesson.lesson_content) ? lesson.lesson_content : [];
    var hasContent = content.some(function (x, i) {
      return (i === 0 || !x.interaction || String(x.interaction.type || "none") === "none") && String(x.content || "").trim();
    });
    if (!hasContent) problems.push("missing content");
    var nq = countQuestions(lesson);
    if (nq < 5) problems.push("only " + nq + "/5 questions");
    return problems;
  }

  function groupLessons() {
    var bySeries = {};
    var ungrouped = [];
    state.lessons.forEach(function (l) {
      if (l.series_id) {
        (bySeries[l.series_id] = bySeries[l.series_id] || []).push(l);
      } else {
        ungrouped.push(l);
      }
    });
    Object.keys(bySeries).forEach(function (k) {
      bySeries[k].sort(function (a, b) { return (a.order_index || 0) - (b.order_index || 0); });
    });
    var seriesById = {};
    state.series.forEach(function (s) { seriesById[s.id] = s; });
    var groups = state.series.map(function (s) {
      return { series: s, bites: bySeries[s.id] || [] };
    });
    // Bites whose series row is gone (deleted) behave as ungrouped.
    Object.keys(bySeries).forEach(function (k) {
      if (!seriesById[k]) ungrouped = ungrouped.concat(bySeries[k]);
    });
    return { groups: groups, ungrouped: ungrouped };
  }

  async function createTopicAndGo() {
    try {
      if (elements.createLessonBtn) elements.createLessonBtn.disabled = true;
      const { data: { session } } = await window.supabase.auth.getSession();
      if (!session || !session.user) { window.location.href = "login.html"; return; }
      const s = await window.AssemblyLabSeries.createSeries(session.user.id, {
        title: "Untitled Topic", description: "", status: "draft", email: session.user.email || ""
      });
      window.location.href = "teacherSeries-build.html?seriesId=" + encodeURIComponent(s.id);
    } catch (e) {
      console.error(e);
      setActionFeedback("Unable to create lesson topic right now.", "error");
      if (elements.createLessonBtn) elements.createLessonBtn.disabled = false;
    }
  }

  function renderCards(container, items, emptyText, iconClass) {
    if (!container) return;

    if (!items.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<div class='empty-icon-badge'><i class='" + sanitizeIconClass(iconClass) + "' aria-hidden='true'></i></div>"
        + "<h4>No Lessons Found</h4>"
        + "<p>" + escapeHtml(emptyText) + " Lessons you author will appear here with codes, series tags, and review actions.</p>"
        + "<button type='button' class='empty-cta' data-create-lesson><i class='fa-solid fa-plus' aria-hidden='true'></i>Create Your First Lesson</button>"
        + "</div>";
      var cta = container.querySelector("[data-create-lesson]");
      if (cta) cta.addEventListener("click", function () { createTopicAndGo(); });
      return;
    }

    container.innerHTML = items.map(function (item) {
      const status = String(item.status || "draft");
      const updatedAt = item.updated_at ? formatDate(item.updated_at) : "No updates yet";
      const sectionCount = Array.isArray(item.lesson_content) ? item.lesson_content.length : 0;
      const shareCode = String(item.share_code || "").trim();
      const isLesson = item.id && !item.attemptId;
      const cardStatus = isLesson ? String(item.status || "draft").toLowerCase() : "pending";
      const cardLabel = escapeHtml(item.title || (isLesson ? "Untitled Lesson" : "Unknown Lesson"));
      const pillCls = statusPillClass(isLesson ? status : "pending");
      const pillText = escapeHtml(isLesson ? statusPillLabel(status) : "Pending");
      const seriesBadge = "";
      const questionCount = (function () {
        if (!isLesson || !Array.isArray(item.lesson_content)) return 0;
        return item.lesson_content.filter(function (x) {
          return x && x.interaction && String(x.interaction.type || "none") !== "none";
        }).length;
      })();
      const emptyDraft = isLesson && String(item.status || "draft").toLowerCase() === "draft"
        && sectionCount === 0 && (!item.title || /untitled/i.test(item.title || ""));
      return ""
        + "<article class='lesson-home-item" + (isLesson ? "" : " attempt-card") + (emptyDraft ? " is-empty-draft" : "") + "' data-status='" + escapeHtml(cardStatus) + "'" + (isLesson ? " data-drawer-lesson='" + escapeHtml(item.id || "") + "' role='button' tabindex='0' aria-label='Open details for " + cardLabel + "'" : "") + ">"
        + (isLesson ? "<input type='checkbox' class='select-box' data-select-lesson='" + escapeHtml(item.id || "") + "' aria-label='Select " + cardLabel + "'>" : "")
        + "<div class='card-top-row'><span style='display:inline-flex;align-items:center;gap:8px;'><span class='topic-icon'><i class='fa-solid fa-code' aria-hidden='true'></i></span><span class='status-pill " + pillCls + "'>" + pillText + "</span></span><span class='card-arrow' aria-hidden='true'>→</span></div>"
        + "<div class='lesson-card-main'>"
        + "<h4>" + escapeHtml(item.title || (isLesson ? "Untitled Lesson" : "Unknown Lesson")) + "</h4>"
        + (isLesson
          ? "<p class='lesson-meta'>" + sectionCount + " Bites &bull; " + questionCount + " Questions &bull; " + escapeHtml(fmtShort(item.updated_at)) + "</p>"
          : "<p class='lesson-meta'>Student: " + escapeHtml(item.studentName || item.userEmail || "Unknown") + "</p>"
          + "<p class='lesson-meta'>Lesson: " + escapeHtml(item.lessonTitle || "Unknown Lesson") + "</p>"
          + "<p class='lesson-meta'>Submitted: " + escapeHtml(formatDate(item.submittedAt)) + "</p>")
        + "</div>"
        + ((!isLesson)
          ? "<div class='card-actions'><button type='button' class='mini-btn accent progress-review-btn' data-id='" + escapeHtml(item.id) + "' aria-label='Review attempt: " + cardLabel + "'><i class='fa-solid fa-eye' aria-hidden='true'></i>Review</button></div>"
          : "")
        + "</article>";
    }).join("");

    container.querySelectorAll(".lesson-edit-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const lessonId = button.getAttribute("data-id") || "";
        const seriesId = button.getAttribute("data-series") || "";
        window.location.href = "teacherLesson-create.html?lessonId=" + encodeURIComponent(lessonId)
          + (seriesId ? "&seriesId=" + encodeURIComponent(seriesId) : "");
      });
    });

    container.querySelectorAll(".lesson-copy-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const code = String(button.getAttribute("data-code") || "").trim();
        if (!code) return;
        copyTextWithFallback(code).then(function () {
          setActionFeedback("Lesson code copied: " + code, "success");
        }).catch(function () {
          setActionFeedback("Unable to copy code automatically. Code: " + code, "error");
        });
      });
    });

    container.querySelectorAll(".lesson-quiz-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const lessonId = button.getAttribute("data-id") || "";
        var lesson = state.lessons.filter(function (l) { return String(l.id) === String(lessonId); })[0];
        try {
          if (lesson && Array.isArray(lesson.lesson_content) && window.AssemblyLabGenerator) {
            var qs = window.AssemblyLabGenerator.lessonToQuizQuestions(lesson.lesson_content);
            if (qs && qs.length) {
              sessionStorage.setItem("al_generated_quiz", JSON.stringify({ title: (lesson.title || "Lesson") + " Quiz", questions: qs, source_lesson_id: lessonId }));
              window.location.href = "teacherQuiz-create.html?fromLesson=1";
              return;
            }
          }
        } catch (e) {}
        window.location.href = "teacherQuiz-create.html?fromLesson=" + encodeURIComponent(lessonId);
      });
    });

    container.querySelectorAll(".lesson-archive-btn").forEach(function (button) {
      button.addEventListener("click", async function () {
        const lessonId = button.getAttribute("data-id") || "";
        if (!lessonId) return;
        const ok = await confirmDialog({
          title: "Archive lesson?",
          body: "It will be hidden from Published but kept in the Archive tab. You can restore it anytime.",
          confirmText: "Archive",
          danger: false
        });
        if (!ok) return;
        try {
          button.disabled = true;
          const { error } = await window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", lessonId);
          if (error) throw error;
          setActionFeedback("Lesson archived.", "success");
          await loadLessons();
        } catch (e) {
          console.error("Archive failed:", e);
          setActionFeedback("Unable to archive right now.", "error");
          button.disabled = false;
        }
      });
    });

    container.querySelectorAll(".progress-review-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const attemptId = button.getAttribute("data-id") || "";
        window.location.href = "teacherLesson-progress.html?attemptId=" + encodeURIComponent(attemptId);
      });
    });

    bindSeriesActions(container);

    if (typeof window.__alApplyLessonFilter === "function") {
      try { window.__alApplyLessonFilter(); } catch (e) {}
    }
  }

  // ---- Lesson Detail Drawer (outline + students) ----

  function fmtShort(value) {
    if (!value) return "—";
    try {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return "—";
      return d.toLocaleString([], { month: "short", day: "numeric" });
    } catch (e) { return "—"; }
  }

  // ---- Topics-first rendering: bites live in the drawer, cards stay clean ----
  function seriesCardHTML(group) {
    var s = group.series;
    var bites = group.bites || [];
    var status = String(s.status || "draft");
    var totalQ = bites.reduce(function (n, b) { return n + countQuestions(b); }, 0);
    var emptyDraft = String(status).toLowerCase() === "draft" && !bites.length && (!s.title || /untitled/i.test(s.title));
    var iconTone = String(status).toLowerCase() === "published" ? "green" : "";
    return ""
      + "<article class='lesson-home-item series-group" + (emptyDraft ? " is-empty-draft" : "") + "' data-status='" + escapeHtml(status.toLowerCase()) + "' data-drawer-series='" + escapeHtml(s.id) + "' role='button' tabindex='0' aria-label='Open details for " + escapeHtml(s.title || "Untitled Topic") + "'>"
      + "<input type='checkbox' class='select-box' data-select-series='" + escapeHtml(s.id) + "' aria-label='Select " + escapeHtml(s.title || "Untitled Topic") + "'>"
      + "<div class='card-top-row'><span style='display:inline-flex;align-items:center;gap:8px;'><span class='topic-icon " + iconTone + "'><i class='fa-solid fa-book-open' aria-hidden='true'></i></span><span class='status-pill " + statusPillClass(status) + "'>" + escapeHtml(statusPillLabel(status)) + "</span></span>"
      + "<span class='card-arrow' aria-hidden='true'>→</span></div>"
      + "<div class='lesson-card-main'>"
      + "<h4>" + escapeHtml(s.title || "Untitled Topic") + "</h4>"
      + "<p class='lesson-meta'>" + bites.length + " Bites &bull; " + totalQ + " Questions &bull; " + escapeHtml(fmtShort(s.updated_at)) + "</p>"
      + "</div>"
      + "</article>";
  }

  function currentView() {
    try { return localStorage.getItem("al_lesson_view") === "grid" ? "grid" : "table"; }
    catch (e) { return "table"; }
  }

  function isEmptyDraftSeries(s, bites) {
    return String(s.status || "draft").toLowerCase() === "draft"
      && (!bites || !bites.length) && (!s.title || /untitled/i.test(s.title || ""));
  }

  function tableHeadHTML() {
    return "<div class='ltable-head' role='row' aria-hidden='true'><span class='c-check'></span><span>Topic Title</span><span>Status</span><span>Structure</span><span>Section</span><span>Modified</span><span></span></div>";
  }

  function assignSlot(kind, id) {
    return "<span data-assign-for='" + kind + ":" + escapeHtml(id || "") + "' class='assign-none'>…</span>";
  }

  function seriesRowHTML(group) {
    var s = group.series;
    var bites = group.bites || [];
    var status = String(s.status || "draft");
    var totalQ = bites.reduce(function (n, b) { return n + countQuestions(b); }, 0);
    var empty = isEmptyDraftSeries(s, bites);
    var iconTone = String(status).toLowerCase() === "published" ? "green" : "";
    return "<div class='ltable-row' role='row' data-status='" + escapeHtml(status.toLowerCase()) + "' data-drawer-series='" + escapeHtml(s.id) + "' tabindex='0' aria-label='Open details for " + escapeHtml(s.title || "Untitled Topic") + "'>"
      + "<span class='c-check select-box' role='cell'><input type='checkbox' data-select-series='" + escapeHtml(s.id) + "' aria-label='Select " + escapeHtml(s.title || "Untitled Topic") + "'></span>"
      + "<span class='c-title' role='cell'><span class='topic-icon " + iconTone + "'><i class='fa-solid fa-book-open' aria-hidden='true'></i></span><span>" + escapeHtml(s.title || "Untitled Topic") + "</span></span>"
      + "<span class='c-status' role='cell'><span class='status-pill " + statusPillClass(status) + "'>" + escapeHtml(statusPillLabel(status)) + "</span></span>"
      + "<span class='c-struct c-meta' role='cell'>" + bites.length + " Bites &bull; " + totalQ + " Qs</span>"
      + "<span class='c-sections' role='cell'>" + assignSlot("series", s.id) + "</span>"
      + "<span class='c-modified c-meta' role='cell'>" + escapeHtml(fmtShort(s.updated_at)) + "</span>"
      + "<span class='c-actions' role='cell'><button type='button' class='row-chevron' data-drawer-series='" + escapeHtml(s.id) + "' aria-label='Open details'>›</button></span>"
      + "</div>";
  }

  function lessonRowHTML(item) {
    var status = String(item.status || "draft");
    var content = Array.isArray(item.lesson_content) ? item.lesson_content : [];
    var q = content.filter(function (x) { return x && x.interaction && String(x.interaction.type || "none") !== "none"; }).length;
    return "<div class='ltable-row' role='row' data-status='" + escapeHtml(status.toLowerCase()) + "' data-drawer-lesson='" + escapeHtml(item.id || "") + "' tabindex='0' aria-label='Open details for " + escapeHtml(item.title || "Untitled Lesson") + "'>"
      + "<span class='c-check select-box' role='cell'><input type='checkbox' data-select-lesson='" + escapeHtml(item.id || "") + "' aria-label='Select " + escapeHtml(item.title || "Untitled Lesson") + "'></span>"
      + "<span class='c-title' role='cell'><span class='topic-icon'><i class='fa-solid fa-code' aria-hidden='true'></i></span><span>" + escapeHtml(item.title || "Untitled Lesson") + "</span></span>"
      + "<span class='c-status' role='cell'><span class='status-pill " + statusPillClass(status) + "'>" + escapeHtml(statusPillLabel(status)) + "</span></span>"
      + "<span class='c-struct c-meta' role='cell'>" + content.length + " parts &bull; " + q + " Qs</span>"
      + "<span class='c-sections' role='cell'>" + assignSlot("lesson", item.id) + "</span>"
      + "<span class='c-modified c-meta' role='cell'>" + escapeHtml(fmtShort(item.updated_at)) + "</span>"
      + "<span class='c-actions' role='cell'><button type='button' class='row-chevron' data-drawer-lesson='" + escapeHtml(item.id || "") + "' aria-label='Open details'>›</button></span>"
      + "</div>";
  }

  function renderTableTab(container, groups, ungrouped, emptyText, iconClass) {
    if (!container) return;
    if (!groups.length && !ungrouped.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<div class='empty-icon-badge'><i class='" + sanitizeIconClass(iconClass) + "' aria-hidden='true'></i></div>"
        + "<h4>No Lesson Topics Yet</h4>"
        + "<p>" + escapeHtml(emptyText) + "</p>"
        + "<button type='button' class='empty-cta' data-create-lesson><i class='fa-solid fa-plus' aria-hidden='true'></i>Create Your First Lesson</button>"
        + "</div>";
      var cta = container.querySelector("[data-create-lesson]");
      if (cta) cta.addEventListener("click", function () { createTopicAndGo(); });
      return;
    }
    var mainGroups = groups.filter(function (g) { return !isEmptyDraftSeries(g.series, g.bites); });
    var emptyGroups = groups.filter(function (g) { return isEmptyDraftSeries(g.series, g.bites); });
    var html = "<div class='ltable' role='table'>" + tableHeadHTML()
      + mainGroups.map(seriesRowHTML).join("")
      + ungrouped.map(lessonRowHTML).join("") + "</div>";
    if (emptyGroups.length) {
      html += "<details class='empty-drafts'><summary>Empty drafts (" + emptyGroups.length + ") — untitled topics with no bites</summary>"
        + "<div class='ltable' role='table'>" + emptyGroups.map(seriesRowHTML).join("") + "</div></details>";
    }
    container.innerHTML = html;
    bindSeriesActions(container);
    if (typeof window.__alApplyLessonFilter === "function") {
      try { window.__alApplyLessonFilter(); } catch (e) {}
    }
  }

  function renderTopicTab(container, groups, ungrouped, emptyText, iconClass) {
    if (currentView() === "table") {
      renderTableTab(container, groups, ungrouped, emptyText, iconClass);
      return;
    }
    if (!container) return;
    if (!groups.length && !ungrouped.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<div class='empty-icon-badge'><i class='" + sanitizeIconClass(iconClass) + "' aria-hidden='true'></i></div>"
        + "<h4>No Lesson Topics Yet</h4>"
        + "<p>" + escapeHtml(emptyText) + "</p>"
        + "<button type='button' class='empty-cta' data-create-lesson><i class='fa-solid fa-plus' aria-hidden='true'></i>Create Your First Lesson</button>"
        + "</div>";
      var cta = container.querySelector("[data-create-lesson]");
      if (cta) cta.addEventListener("click", function () { createTopicAndGo(); });
      return;
    }
    container.innerHTML = groups.map(seriesCardHTML).join("");
    if (ungrouped.length) {
      var temp = document.createElement("div");
      renderCards(temp, ungrouped, "", iconClass);
      while (temp.firstChild) container.appendChild(temp.firstChild);
    }
    bindSeriesActions(container);
    if (typeof window.__alApplyLessonFilter === "function") {
      try { window.__alApplyLessonFilter(); } catch (e) {}
    }
  }

  function bindSeriesActions(container) {
    // Whole-card click (and keyboard) opens the detail drawer. Guarded — safe to call twice.
    container.querySelectorAll("[data-drawer-series]").forEach(function (node) {
      if (node.dataset.drawerBound) return;
      node.dataset.drawerBound = "1";
      if (node.tagName === "BUTTON") {
        node.addEventListener("click", function (e) {
          e.stopPropagation();
          openDrawerSeries(node.getAttribute("data-drawer-series") || "");
        });
        return;
      }
      node.addEventListener("click", function (e) {
        if (e.target.closest("button, a, input, select, textarea, label")) return;
        if (state.selecting) { toggleNodeSelected(node); return; }
        openDrawerSeries(node.getAttribute("data-drawer-series") || "");
      });
      node.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (state.selecting) { toggleNodeSelected(node); return; }
          openDrawerSeries(node.getAttribute("data-drawer-series") || "");
        }
      });
    });
    container.querySelectorAll("[data-drawer-lesson]").forEach(function (node) {
      if (node.dataset.drawerBound) return;
      node.dataset.drawerBound = "1";
      if (node.tagName === "BUTTON") {
        node.addEventListener("click", function (e) {
          e.stopPropagation();
          openDrawerLesson(node.getAttribute("data-drawer-lesson") || "");
        });
        return;
      }
      node.addEventListener("click", function (e) {
        if (e.target.closest("button, a, input, select, textarea, label")) return;
        if (state.selecting) { toggleNodeSelected(node); return; }
        openDrawerLesson(node.getAttribute("data-drawer-lesson") || "");
      });
      node.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (state.selecting) { toggleNodeSelected(node); return; }
          openDrawerLesson(node.getAttribute("data-drawer-lesson") || "");
        }
      });
    });
    container.querySelectorAll("[data-select-series], [data-select-lesson]").forEach(function (box) {
      if (box.dataset.selectBound) return;
      box.dataset.selectBound = "1";
      var k = box.hasAttribute("data-select-series")
        ? selKey("series", box.getAttribute("data-select-series"))
        : selKey("lesson", box.getAttribute("data-select-lesson"));
      box.checked = state.selected.has(k);
      box.addEventListener("change", function () {
        if (box.checked) state.selected.add(k);
        else state.selected.delete(k);
        var host = box.closest("[data-drawer-series], [data-drawer-lesson]");
        if (host) host.classList.toggle("is-selected", box.checked);
        updateBulkUI();
      });
    });
  }

  // ---- Multi-select + bulk Archive / Restore ----
  function selKey(kind, id) { return kind + ":" + id; }

  function nodeSelectBox(node) {
    return node.querySelector("[data-select-series], [data-select-lesson]");
  }

  function nodeSelectKey(box) {
    if (!box) return null;
    return box.hasAttribute("data-select-series")
      ? selKey("series", box.getAttribute("data-select-series"))
      : selKey("lesson", box.getAttribute("data-select-lesson"));
  }

  // In select mode the whole card/row toggles selection instead of opening the drawer.
  function toggleNodeSelected(node) {
    var box = nodeSelectBox(node);
    if (!box) return;
    var on = !box.checked;
    box.checked = on;
    node.classList.toggle("is-selected", on);
    var k = nodeSelectKey(box);
    if (!k) return;
    if (on) state.selected.add(k);
    else state.selected.delete(k);
    updateBulkUI();
  }

  function activePanel() {
    return document.querySelector(".tab-panel.is-active");
  }

  function activeTabIsArchive() {
    var btn = document.querySelector(".tab-btn.is-active");
    return btn && btn.getAttribute("data-tab") === "archived";
  }

  function visibleBoxes() {
    var panel = activePanel();
    if (!panel) return [];
    return Array.prototype.slice.call(panel.querySelectorAll("[data-select-series], [data-select-lesson]"))
      .filter(function (b) { return b.offsetParent !== null; });
  }

  function updateBulkUI() {
    var count = document.getElementById("selectCount");
    var actionBtn = document.getElementById("bulkActionBtn");
    var deleteBtn = document.getElementById("bulkDeleteBtn");
    var allBox = document.getElementById("selectAllBox");
    var n = state.selected.size;
    var isArchive = activeTabIsArchive();
    if (count) count.textContent = n + " selected";
    if (actionBtn) {
      actionBtn.textContent = isArchive ? "Restore selected" : "Archive selected";
      actionBtn.disabled = n === 0;
      actionBtn.style.opacity = n === 0 ? "0.55" : "";
    }
    if (deleteBtn) {
      deleteBtn.style.display = isArchive ? "" : "none";
      deleteBtn.disabled = n === 0;
      deleteBtn.style.opacity = n === 0 ? "0.55" : "";
    }
    if (allBox) {
      var boxes = visibleBoxes();
      var checked = boxes.filter(function (b) { return b.checked; }).length;
      allBox.checked = boxes.length > 0 && checked === boxes.length;
      allBox.indeterminate = checked > 0 && checked < boxes.length;
    }
  }

  function setSelectMode(on) {
    state.selecting = !!on;
    var manager = document.getElementById("tabbedLessonManager");
    var bar = document.getElementById("bulkBar");
    var toggle = document.getElementById("selectModeBtn");
    if (manager) manager.classList.toggle("is-selecting", state.selecting);
    if (bar) bar.classList.toggle("hidden", !state.selecting);
    if (toggle) toggle.setAttribute("aria-pressed", state.selecting ? "true" : "false");
    if (!state.selecting) {
      state.selected.clear();
      var allBox = document.getElementById("selectAllBox");
      if (allBox) { allBox.checked = false; allBox.indeterminate = false; }
      document.querySelectorAll("[data-select-series], [data-select-lesson]").forEach(function (b) { b.checked = false; });
      document.querySelectorAll(".is-selected").forEach(function (n) { n.classList.remove("is-selected"); });
    }
    updateBulkUI();
  }

  function bindSelectChrome() {
    if (window.__alSelectChromeBound) return;
    window.__alSelectChromeBound = true;
    var toggle = document.getElementById("selectModeBtn");
    if (toggle) toggle.addEventListener("click", function () { setSelectMode(!state.selecting); });
    var cancel = document.getElementById("bulkCancelBtn");
    if (cancel) cancel.addEventListener("click", function () { setSelectMode(false); });
    var allBox = document.getElementById("selectAllBox");
    if (allBox) allBox.addEventListener("change", function () {
      visibleBoxes().forEach(function (b) {
        b.checked = allBox.checked;
        var k = b.hasAttribute("data-select-series")
          ? selKey("series", b.getAttribute("data-select-series"))
          : selKey("lesson", b.getAttribute("data-select-lesson"));
        if (allBox.checked) state.selected.add(k);
        else state.selected.delete(k);
        var host = b.closest("[data-drawer-series], [data-drawer-lesson]");
        if (host) host.classList.toggle("is-selected", b.checked);
      });
      updateBulkUI();
    });
    var actionBtn = document.getElementById("bulkActionBtn");
    if (actionBtn) actionBtn.addEventListener("click", bulkAction);
    var deleteBtn = document.getElementById("bulkDeleteBtn");
    if (deleteBtn) deleteBtn.addEventListener("click", bulkDelete);
    document.querySelectorAll(".tab-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (state.selecting) {
          state.selected.clear();
          var ab = document.getElementById("selectAllBox");
          if (ab) { ab.checked = false; ab.indeterminate = false; }
          document.querySelectorAll(".is-selected").forEach(function (n) { n.classList.remove("is-selected"); });
          updateBulkUI();
        }
      });
    });
  }

  // Styled in-page confirm modal (replaces native window.confirm).
  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var modal = document.getElementById("lessonConfirmModal");
      if (!modal) {
        try { resolve(window.confirm(opts.body || "Are you sure?")); }
        catch (e) { resolve(false); }
        return;
      }
      var titleEl = document.getElementById("lessonConfirmTitle");
      var bodyEl = document.getElementById("lessonConfirmBody");
      var okBtn = document.getElementById("lessonConfirmOkBtn");
      var cancelBtn = document.getElementById("lessonConfirmCancelBtn");
      titleEl.textContent = opts.title || "Are you sure?";
      bodyEl.textContent = opts.body || "";
      okBtn.textContent = opts.confirmText || "Confirm";
      okBtn.classList.toggle("danger", !!opts.danger);
      modal.classList.remove("hidden");
      if (cancelBtn) cancelBtn.focus();
      function done(val) {
        modal.classList.add("hidden");
        okBtn.onclick = null;
        if (cancelBtn) cancelBtn.onclick = null;
        modal.onmousedown = null;
        document.removeEventListener("keydown", onKey);
        resolve(val);
      }
      function onKey(e) {
        if (e.key === "Escape") { e.preventDefault(); done(false); }
        else if (e.key === "Enter" && document.activeElement !== cancelBtn) { e.preventDefault(); done(true); }
      }
      okBtn.onclick = function () { done(true); };
      if (cancelBtn) cancelBtn.onclick = function () { done(false); };
      modal.onmousedown = function (e) { if (e.target === modal) done(false); };
      document.addEventListener("keydown", onKey);
    });
  }

  async function bulkAction() {
    if (!state.selected.size) return;
    var restore = activeTabIsArchive();
    var seriesIds = [], lessonIds = [];
    state.selected.forEach(function (k) {
      var i = k.indexOf(":");
      var kind = k.slice(0, i), id = k.slice(i + 1);
      if (kind === "series") seriesIds.push(id);
      else lessonIds.push(id);
    });
    // Include bites of selected series
    var biteIds = [];
    seriesIds.forEach(function (sid) {
      state.lessons.forEach(function (l) {
        if (String(l.series_id || "") === String(sid)) biteIds.push(l.id);
      });
    });
    var label = restore ? "Restore" : "Archive";
    var proceed = await confirmDialog({
      title: label + " " + state.selected.size + " selected item" + (state.selected.size === 1 ? "" : "s") + "?",
      body: restore ? "Selected items go back to drafts." : "Topics archive together with their bites. Find them anytime in the Archive tab.",
      confirmText: label,
      danger: !restore
    });
    if (!proceed) return;
    try {
      setActionFeedback(label === "Restore" ? "Restoring..." : "Archiving...", "ok");
      var sb = window.supabase;
      if (restore) {
        if (seriesIds.length) {
          const { error } = await sb.from("lesson_series").update({ status: "draft", is_active: false }).in("id", seriesIds);
          if (error) throw error;
        }
        var toDraft = biteIds.concat(lessonIds);
        if (toDraft.length) {
          const { error } = await sb.from("lessons").update({ status: "draft", is_active: false }).in("id", toDraft);
          if (error) throw error;
        }
      } else {
        if (seriesIds.length) {
          const { error } = await sb.from("lesson_series").update({ status: "archived", is_active: false }).in("id", seriesIds);
          if (error) throw error;
        }
        var toArch = biteIds.concat(lessonIds);
        if (toArch.length) {
          const { error } = await sb.from("lessons").update({ status: "archived", is_active: false }).in("id", toArch);
          if (error) throw error;
        }
      }
      setActionFeedback(restore ? "Restored to drafts." : "Archived.", "success");
      setSelectMode(false);
      await loadLessons();
      await loadSeries();
      renderLessonHome();
    } catch (e) {
      console.error(e);
      setActionFeedback("Bulk action failed. Please try again.", "error");
    }
  }

  // Permanent delete helpers. Assignments cascade; quizzes keep working
  // (provenance nulls out). Bites with student records can't be deleted
  // (teacher RLS) — those stay archived and are reported, never lost.
  async function tryDeleteLesson(id) {
    const { error } = await window.supabase.from("lessons").delete().eq("id", id);
    if (error) throw error;
  }

  async function deleteSeriesEverywhere(seriesId, biteIds) {
    var gone = 0, kept = 0;
    for (const bid of (biteIds || [])) {
      try { await tryDeleteLesson(bid); gone++; }
      catch (e) {
        await window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", bid);
        kept++;
      }
    }
    try {
      const { error } = await window.supabase.from("lesson_series").delete().eq("id", seriesId);
      if (error) throw error;
      return { gone: gone, kept: kept, seriesGone: true };
    } catch (e) {
      await window.supabase.from("lesson_series").update({ status: "archived", is_active: false }).eq("id", seriesId);
      return { gone: gone, kept: kept, seriesGone: false };
    }
  }

  function selectedTargets() {
    var seriesIds = [], lessonIds = [];
    state.selected.forEach(function (k) {
      var i = k.indexOf(":");
      var kind = k.slice(0, i), id = k.slice(i + 1);
      if (kind === "series") seriesIds.push(id);
      else lessonIds.push(id);
    });
    var biteIds = [];
    seriesIds.forEach(function (sid) {
      state.lessons.forEach(function (l) {
        if (String(l.series_id || "") === String(sid)) biteIds.push(l.id);
      });
    });
    return { seriesIds: seriesIds, lessonIds: lessonIds, biteIds: biteIds };
  }

  async function bulkDelete() {
    if (!state.selected.size) return;
    var n = state.selected.size;
    var go = await confirmDialog({
      title: "Permanently delete " + n + " selected item" + (n === 1 ? "" : "s") + "?",
      body: "This cannot be undone. Bites with student records will be kept (archived) instead.",
      confirmText: "Delete",
      danger: true
    });
    if (!go) return;
    try {
      setActionFeedback("Deleting...", "ok");
      var t = selectedTargets();
      var gone = 0, kept = 0;
      for (const sid of t.seriesIds) {
        var bites = [];
        state.lessons.forEach(function (l) {
          if (String(l.series_id || "") === String(sid)) bites.push(l.id);
        });
        var r = await deleteSeriesEverywhere(sid, bites);
        gone += r.gone + (r.seriesGone ? 1 : 0);
        kept += r.kept + (r.seriesGone ? 0 : 1);
      }
      for (const lid of t.lessonIds) {
        try { await tryDeleteLesson(lid); gone++; }
        catch (e) {
          await window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", lid);
          kept++;
        }
      }
      setActionFeedback(
        kept ? ("Deleted " + gone + ", kept " + kept + " with student records (archived).") : ("Deleted " + gone + " item" + (gone === 1 ? "" : "s") + "."),
        "success"
      );
      setSelectMode(false);
      await loadLessons();
      await loadSeries();
      renderLessonHome();
    } catch (e) {
      console.error(e);
      setActionFeedback("Delete failed. Please try again.", "error");
    }
  }

  async function publishSeries(seriesId) {
    if (!seriesId) return;
    var found = groupLessons().groups.filter(function (g) { return String(g.series.id) === String(seriesId); })[0];
    if (!found) return;
    if (!found.bites.length) {
      setActionFeedback("Add at least one bite-size lesson before publishing this topic.", "error");
      return;
    }
    var bad = [];
    found.bites.forEach(function (b, i) {
      var issues = biteIssues(b);
      if (issues.length) bad.push((i + 1) + ". " + (b.title || "Untitled bite") + " (" + issues.join(", ") + ")");
    });
    if (bad.length) {
      setActionFeedback("These bites are not ready: " + bad.join("; "), "error");
      return;
    }
    try {
      setActionFeedback("Publishing topic...", "ok");
      const { error: sErr } = await window.supabase.from("lesson_series").update({ status: "published", is_active: true }).eq("id", seriesId);
      if (sErr) throw sErr;
      const { error: lErr } = await window.supabase.from("lessons")
        .update({ status: "published", is_active: true })
        .in("id", found.bites.map(function (b) { return b.id; }));
      if (lErr) throw lErr;
      setActionFeedback("Topic published — post it to a section to make it visible.", "success");
      await loadLessons();
      await loadSeries();
      renderLessonHome();
    } catch (e) {
      console.error(e);
      setActionFeedback("Unable to publish topic right now.", "error");
    }
  }

  async function genQuizSeries(seriesId) {
    if (!seriesId) return;
    var found = groupLessons().groups.filter(function (g) { return String(g.series.id) === String(seriesId); })[0];
    if (!found) return;
    try {
      var content = [];
      found.bites.forEach(function (l) {
        if (Array.isArray(l.lesson_content)) content = content.concat(l.lesson_content);
      });
      var qs = window.AssemblyLabGenerator ? window.AssemblyLabGenerator.lessonToQuizQuestions(content) : [];
      if (!qs || !qs.length) {
        setActionFeedback("No quiz-able questions in this topic yet.", "error");
        return;
      }
      sessionStorage.setItem("al_generated_quiz", JSON.stringify({ title: (found.series.title || "Topic") + " Quiz", questions: qs }));
      try { sessionStorage.setItem("al_generated_source", seriesId); } catch (e) {}
      window.location.href = "teacherQuiz-create.html?fromSeries=1";
    } catch (e) {
      console.error(e);
      setActionFeedback("Unable to draft quiz right now.", "error");
    }
  }

  async function loadSeries() {
    try {
      state.series = await window.AssemblyLabSeries.mySeries(state.user.uid, false);
    } catch (e) {
      console.error("Error loading series:", e);
      state.series = [];
    }
  }

  // ---- Lesson Detail Drawer ----
  state.drawer = { kind: null, id: null };

  function drawerEls() {
    return {
      backdrop: document.getElementById("drawerBackdrop"),
      drawer: document.getElementById("lessonDetailDrawer"),
      pillRow: document.getElementById("drawerPillRow"),
      title: document.getElementById("drawerTitle"),
      edit: document.getElementById("drawerEditBtn"),
      publish: document.getElementById("drawerPublishBtn"),
      copy: document.getElementById("drawerCopyBtn"),
      archive: document.getElementById("drawerArchiveBtn"),
      tabOutline: document.getElementById("drawerTabOutline"),
      tabStudents: document.getElementById("drawerTabStudents"),
      paneOutline: document.getElementById("drawerPaneOutline"),
      paneStudents: document.getElementById("drawerPaneStudents"),
      outline: document.getElementById("drawerOutline"),
      rosterSummary: document.getElementById("drawerRosterSummary"),
      roster: document.getElementById("drawerRoster")
    };
  }

  function drawerContext() {
    if (state.drawer.kind === "series") {
      var g = groupLessons().groups.filter(function (x) { return String(x.series.id) === String(state.drawer.id); })[0];
      return g ? { kind: "series", series: g.series, bites: g.bites } : null;
    }
    if (state.drawer.kind === "lesson") {
      var l = state.lessons.filter(function (x) { return String(x.id) === String(state.drawer.id); })[0];
      return l ? { kind: "lesson", lesson: l } : null;
    }
    return null;
  }

  function openDrawerSeries(id) {
    state.drawer = { kind: "series", id: id };
    renderDrawer();
    showDrawer(true);
  }

  function openDrawerLesson(id) {
    state.drawer = { kind: "lesson", id: id };
    renderDrawer();
    showDrawer(true);
  }

  function showDrawer(open) {
    var d = drawerEls();
    if (d.drawer) {
      d.drawer.classList.toggle("is-open", !!open);
      d.drawer.setAttribute("aria-hidden", open ? "false" : "true");
    }
    if (d.backdrop) d.backdrop.classList.toggle("is-open", !!open);
    if (open) {
      var close = document.getElementById("drawerCloseBtn");
      if (close) close.focus();
    }
  }

  function closeDrawer() { showDrawer(false); }

  function setDrawerTab(which) {
    var d = drawerEls();
    var outline = which !== "students";
    if (d.tabOutline) { d.tabOutline.classList.toggle("is-active", outline); d.tabOutline.setAttribute("aria-selected", outline ? "true" : "false"); }
    if (d.tabStudents) { d.tabStudents.classList.toggle("is-active", !outline); d.tabStudents.setAttribute("aria-selected", !outline ? "true" : "false"); }
    if (d.paneOutline) d.paneOutline.classList.toggle("is-active", outline);
    if (d.paneStudents) d.paneStudents.classList.toggle("is-active", !outline);
    if (!outline) loadDrawerRoster();
  }

  function renderDrawer() {
    var ctx = drawerContext();
    var d = drawerEls();
    if (!ctx) { closeDrawer(); return; }
    var isSeries = ctx.kind === "series";
    var title = isSeries ? (ctx.series.title || "Untitled Topic") : (ctx.lesson.title || "Untitled Lesson");
    var status = isSeries ? String(ctx.series.status || "draft") : String(ctx.lesson.status || "draft");
    d.title.textContent = title;
    d.pillRow.innerHTML = "<span class='status-pill " + statusPillClass(status) + "'>" + escapeHtml(statusPillLabel(status)) + "</span>";
    var pubLabel = d.publish.querySelector("span");
    if (pubLabel) pubLabel.textContent = String(status).toLowerCase() === "published" ? "Unpublish" : "Publish";
    if (d.archive) d.archive.innerHTML = String(status).toLowerCase() === "archived"
      ? "<i class='fa-solid fa-trash' aria-hidden='true'></i>Delete"
      : "<i class='fa-solid fa-box-archive' aria-hidden='true'></i>Archive";
    // Outline
    if (isSeries) {
      var bites = ctx.bites || [];
      d.outline.innerHTML = bites.length ? bites.map(function (b, i) {
        var nq = countQuestions(b);
        return "<div class='outline-row'><span class='bite-num'>" + (i + 1) + "</span>"
          + "<span class='bite-main'><strong>" + escapeHtml(b.title || "Untitled bite") + "</strong>"
          + "<small>" + nq + "/5 questions &bull; " + escapeHtml(statusPillLabel(b.status)) + "</small></span>"
          + "<a class='mini-btn' style='text-decoration:none;' href='teacherLesson-create.html?lessonId=" + encodeURIComponent(b.id) + "&seriesId=" + encodeURIComponent(ctx.series.id) + "'>Edit</a></div>";
      }).join("") : "<p class='status-note'>No bite-size lessons yet — open the builder to add some.</p>";
    } else {
      var content = Array.isArray(ctx.lesson.lesson_content) ? ctx.lesson.lesson_content : [];
      var qs = content.filter(function (x) { return x && x.interaction && String(x.interaction.type || "none") !== "none"; });
      d.outline.innerHTML = (qs.length ? qs.map(function (x, i) {
        var prompt = (x.interaction && x.interaction.prompt) || x.title || ("Question " + (i + 1));
        var t = String((x.interaction && x.interaction.type) || "");
        var kind = t === "mcq" ? "Multiple choice" : (t === "fill_blank" ? "Short answer" : t);
        return "<div class='outline-row'><span class='bite-num'>" + (i + 1) + "</span>"
          + "<span class='bite-main'><strong>" + escapeHtml(String(prompt).slice(0, 90)) + "</strong><small>" + escapeHtml(kind) + "</small></span></div>";
      }).join("") : "<p class='status-note'>No questions in this lesson yet.</p>")
        + "<div style='margin-top:10px;'><a class='mini-btn accent' style='text-decoration:none;' href='teacherLesson-create.html?lessonId=" + encodeURIComponent(ctx.lesson.id) + (ctx.lesson.series_id ? "&seriesId=" + encodeURIComponent(ctx.lesson.series_id) : "") + "'>Open in studio</a></div>";
    }
    // Reset roster pane; loads on tab switch (or now if already there)
    d.rosterSummary.innerHTML = "";
    d.roster.innerHTML = "<p class='status-note'>Open the Students tab to load the roster.</p>";
    if (d.tabStudents && d.tabStudents.classList.contains("is-active")) loadDrawerRoster();
  }

  async function loadDrawerRoster() {
    var d = drawerEls();
    var ctx = drawerContext();
    if (!ctx) return;
    d.roster.innerHTML = "<p class='status-note'>Loading roster...</p>";
    d.rosterSummary.innerHTML = "";
    try {
      var sb = window.supabase;
      var isSeries = ctx.kind === "series";
      var biteIds = isSeries ? ctx.bites.map(function (b) { return b.id; }) : [ctx.lesson.id];
      var assignQ = isSeries
        ? sb.from("lesson_assignments").select("class_id").eq("series_id", ctx.series.id)
        : sb.from("lesson_assignments").select("class_id").eq("lesson_id", ctx.lesson.id);
      var aRes = await assignQ;
      if (aRes.error) throw aRes.error;
      var classIds = [...new Set((aRes.data || []).map(function (r) { return r.class_id; }).filter(Boolean))];
      if (!classIds.length) {
        d.roster.innerHTML = "<p class='status-note'>Not posted to any section yet. Post it from the Sections page to see students here.</p>";
        return;
      }
      var mRes = await sb.from("class_students").select("student_id").in("class_id", classIds);
      if (mRes.error) throw mRes.error;
      var studentIds = [...new Set((mRes.data || []).map(function (r) { return r.student_id; }).filter(Boolean))];
      if (!studentIds.length) {
        d.roster.innerHTML = "<p class='status-note'>Sections have no enrolled students yet.</p>";
        return;
      }
      var pRes = await sb.from("user_profiles").select("id,firstname,lastname,email").in("id", studentIds);
      var profiles = {};
      (pRes.data || []).forEach(function (p) { profiles[p.id] = p; });
      var prRes = await sb.from("lesson_progress").select("student_id,lesson_id,completed,progress_percent,last_accessed_at").in("student_id", studentIds).in("lesson_id", biteIds.length ? biteIds : ["00000000-0000-0000-0000-000000000000"]);
      var byStudent = {};
      (prRes.data || []).forEach(function (r) {
        (byStudent[r.student_id] = byStudent[r.student_id] || []).push(r);
      });
      var total = biteIds.length || 1;
      var doneCount = 0;
      var rows = studentIds.map(function (sid) {
        var prof = profiles[sid] || {};
        var name = ((prof.firstname || "") + " " + (prof.lastname || "")).trim() || prof.email || "Student";
        var rowsFor = byStudent[sid] || [];
        var done = rowsFor.filter(function (r) { return r.completed; }).length;
        var pct = Math.round((done / total) * 100);
        var last = rowsFor.map(function (r) { return r.last_accessed_at; }).filter(Boolean).sort().pop() || null;
        var st = done >= total && total > 0 ? ["done", "Completed"] : (done > 0 ? ["progress", "In Progress"] : ["todo", "Not Started"]);
        if (st[0] === "done") doneCount++;
        return { name: name, st: st, done: done, pct: pct, last: last ? formatDate(last) : "—" };
      }).sort(function (a, b) { return b.pct - a.pct; });
      var pctAll = studentIds.length ? Math.round((doneCount / studentIds.length) * 100) : 0;
      d.rosterSummary.innerHTML = "<span class='roster-summary'>" + doneCount + "/" + studentIds.length + " Students Completed (" + pctAll + "%)</span>";
      d.roster.innerHTML = "<table class='roster-table'><thead><tr><th>Student</th><th>Status</th><th>Progress</th><th>Last active</th></tr></thead><tbody>"
        + rows.map(function (r) {
          return "<tr><td>" + escapeHtml(r.name) + "</td>"
            + "<td><span class='roster-pill " + r.st[0] + "'>" + r.st[1] + "</span></td>"
            + "<td>" + r.pct + "% &bull; " + r.done + "/" + total + " bites</td>"
            + "<td>" + escapeHtml(r.last) + "</td></tr>";
        }).join("") + "</tbody></table>";
    } catch (e) {
      console.error(e);
      d.roster.innerHTML = "<p class='status-note'>Unable to load roster right now.</p>";
    }
  }

  async function toggleDrawerStatus() {
    var ctx = drawerContext();
    if (!ctx) return;
    var isSeries = ctx.kind === "series";
    var cur = isSeries ? String(ctx.series.status || "draft") : String(ctx.lesson.status || "draft");
    var toPublished = cur.toLowerCase() !== "published";
    try {
      if (isSeries) {
        if (toPublished) { await publishSeries(ctx.series.id); }
        else {
          const { error } = await window.supabase.from("lesson_series").update({ status: "draft", is_active: false }).eq("id", ctx.series.id);
          if (error) throw error;
          setActionFeedback("Topic unpublished.", "success");
          await loadLessons(); await loadSeries(); renderLessonHome();
        }
      } else {
        const { error } = await window.supabase.from("lessons").update(
          toPublished ? { status: "published", is_active: true } : { status: "draft", is_active: false }
        ).eq("id", ctx.lesson.id);
        if (error) throw error;
        setActionFeedback(toPublished ? "Lesson published." : "Lesson unpublished.", "success");
        await loadLessons(); renderLessonHome();
      }
      renderDrawer();
    } catch (e) {
      console.error(e);
      setActionFeedback("Unable to change status right now.", "error");
    }
  }

  function bindDrawerChrome() {
    var d = drawerEls();
    if (!d.drawer || d.drawer.dataset.chromeBound) return;
    d.drawer.dataset.chromeBound = "1";
    var close = document.getElementById("drawerCloseBtn");
    if (close) close.addEventListener("click", closeDrawer);
    if (d.backdrop) d.backdrop.addEventListener("click", closeDrawer);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && d.drawer.classList.contains("is-open")) closeDrawer();
    });
    if (d.tabOutline) d.tabOutline.addEventListener("click", function () { setDrawerTab("outline"); });
    if (d.tabStudents) d.tabStudents.addEventListener("click", function () { setDrawerTab("students"); });
    if (d.edit) d.edit.addEventListener("click", function () {
      var ctx = drawerContext();
      if (!ctx) return;
      if (ctx.kind === "series") window.location.href = "teacherSeries-build.html?seriesId=" + encodeURIComponent(ctx.series.id);
      else window.location.href = "teacherLesson-create.html?lessonId=" + encodeURIComponent(ctx.lesson.id) + (ctx.lesson.series_id ? "&seriesId=" + encodeURIComponent(ctx.lesson.series_id) : "");
    });
    if (d.publish) d.publish.addEventListener("click", toggleDrawerStatus);
    if (d.copy) d.copy.addEventListener("click", function () {
      var ctx = drawerContext();
      if (!ctx) return;
      var codes = ctx.kind === "series"
        ? ctx.bites.map(function (b) { return String(b.share_code || "").trim(); }).filter(Boolean)
        : [String(ctx.lesson.share_code || "").trim()].filter(Boolean);
      if (!codes.length) { setActionFeedback("No classroom code yet — publish first.", "error"); return; }
      copyTextWithFallback(codes.join("\n")).then(function () {
        setActionFeedback("Code copied.", "success");
      }).catch(function () {
        setActionFeedback("Unable to copy code automatically.", "error");
      });
    });
    if (d.archive) d.archive.addEventListener("click", async function () {
      var ctx = drawerContext();
      if (!ctx) return;
      var alreadyArchived = (ctx.kind === "series" ? String(ctx.series.status || "") : String(ctx.lesson.status || "")).toLowerCase() === "archived";
      if (alreadyArchived) {
        if (!await confirmDialog({
          title: "Permanently delete this " + (ctx.kind === "series" ? "topic and all its bites" : "lesson") + "?",
          body: "This cannot be undone. Bites with student records will be kept (archived) instead.",
          confirmText: "Delete",
          danger: true
        })) return;
        try {
          if (ctx.kind === "series") {
            var r = await deleteSeriesEverywhere(ctx.series.id, ctx.bites.map(function (b) { return b.id; }));
            setActionFeedback(r.kept ? ("Deleted topic. Kept " + r.kept + " bite(s) with student records (archived).") : "Topic deleted.", "success");
          } else {
            try { await tryDeleteLesson(ctx.lesson.id); setActionFeedback("Lesson deleted.", "success"); }
            catch (e) {
              await window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", ctx.lesson.id);
              setActionFeedback("Has student records — kept archived instead.", "success");
            }
          }
          closeDrawer();
          await loadLessons(); await loadSeries(); renderLessonHome();
        } catch (e) {
          console.error(e);
          setActionFeedback("Delete failed. Please try again.", "error");
        }
        return;
      }
      if (!await confirmDialog({
        title: "Archive this " + (ctx.kind === "series" ? "topic and all its bites" : "lesson") + "?",
        body: "Find it anytime in the Archive tab. You can restore it from there.",
        confirmText: "Archive",
        danger: false
      })) return;
      try {
        if (ctx.kind === "series") {
          const { error: sErr } = await window.supabase.from("lesson_series").update({ status: "archived", is_active: false }).eq("id", ctx.series.id);
          if (sErr) throw sErr;
          if (ctx.bites.length) {
            const { error: lErr } = await window.supabase.from("lessons").update({ status: "archived", is_active: false }).in("id", ctx.bites.map(function (b) { return b.id; }));
            if (lErr) throw lErr;
          }
        } else {
          const { error } = await window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", ctx.lesson.id);
          if (error) throw error;
        }
        setActionFeedback("Archived.", "success");
        closeDrawer();
        await loadLessons(); await loadSeries(); renderLessonHome();
      } catch (e) {
        console.error(e);
        setActionFeedback("Unable to archive right now.", "error");
      }
    });
  }

  function copyTextWithFallback(text) {    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).catch(function () {
        return legacyCopyText(text);
      });
    }
    return legacyCopyText(text);
  }

  function legacyCopyText(text) {
    return new Promise(function (resolve, reject) {
      try {
        const area = document.createElement("textarea");
        area.value = String(text || "");
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        if (ok) resolve();
        else reject(new Error("copy failed"));
      } catch (e) {
        reject(e);
      }
    });
  }

  function setTabCount(id, value) {
    var n = document.getElementById(id);
    if (n) n.textContent = String(value);
  }

  // Section-assignment badges for table rows (batched, silent on failure).
  async function refreshAssignBadges() {
    try {
      var nodes = Array.prototype.slice.call(document.querySelectorAll("[data-assign-for]"));
      if (!nodes.length) return;
      var seriesIds = [], lessonIds = [];
      nodes.forEach(function (n) {
        var key = String(n.getAttribute("data-assign-for") || "");
        if (key.indexOf("series:") === 0) seriesIds.push(key.slice(7));
        else if (key.indexOf("lesson:") === 0) lessonIds.push(key.slice(7));
      });
      var links = [];
      if (seriesIds.length) {
        var sRes = await window.supabase.from("lesson_assignments").select("series_id,lesson_id,class_id").in("series_id", seriesIds);
        links = links.concat(sRes.data || []);
      }
      if (lessonIds.length) {
        var lRes = await window.supabase.from("lesson_assignments").select("series_id,lesson_id,class_id").in("lesson_id", lessonIds);
        links = links.concat(lRes.data || []);
      }
      var classIds = [...new Set(links.map(function (r) { return r.class_id; }).filter(Boolean))];
      var titles = {};
      if (classIds.length) {
        var cRes = await window.supabase.from("classes").select("id,title").in("id", classIds);
        (cRes.data || []).forEach(function (c) { titles[c.id] = c.title || "Section"; });
      }
      var byTarget = {};
      links.forEach(function (r) {
        var t = titles[r.class_id];
        if (!t) return;
        var k = r.series_id ? "series:" + r.series_id : (r.lesson_id ? "lesson:" + r.lesson_id : null);
        if (!k) return;
        (byTarget[k] = byTarget[k] || []);
        if (byTarget[k].indexOf(t) === -1) byTarget[k].push(t);
      });
      nodes.forEach(function (n) {
        var key = String(n.getAttribute("data-assign-for") || "");
        var list = byTarget[key] || [];
        if (!list.length) {
          n.textContent = "—";
          n.className = "assign-none";
          return;
        }
        n.className = "";
        n.innerHTML = list.slice(0, 3).map(function (t) {
          return "<span class='assign-tag'>" + escapeHtml(t) + "</span>";
        }).join("") + (list.length > 3 ? "<span class='assign-none'>+" + (list.length - 3) + "</span>" : "");
      });
    } catch (e) { /* badges stay neutral */ }
  }

  function renderLessonHome() {
    // Preserve a fresh toast across the re-render that follows an action
    // (otherwise confirmations like "Deleted" vanish instantly).
    if (lastFeedback.msg && Date.now() - lastFeedback.at < 6000) {
      paintFeedback(lastFeedback.msg, lastFeedback.tone);
    } else {
      paintFeedback("", "ok");
    }
    const grouped = groupLessons();

    // Persist cache after successful render with fresh data
    saveCache();
    const byStatus = function (list, s) {
      return list.filter(function (x) { return String((x.status) || "draft").toLowerCase() === s; });
    };
    const draftGroups = grouped.groups.filter(function (g) { return String(g.series.status || "draft").toLowerCase() === "draft"; });
    const pubGroups = grouped.groups.filter(function (g) { return String(g.series.status || "").toLowerCase() === "published"; });
    const archGroups = grouped.groups.filter(function (g) { return String(g.series.status || "").toLowerCase() === "archived"; });
    const ungroupedDrafts = byStatus(grouped.ungrouped, "draft");
    const ungroupedPub = byStatus(grouped.ungrouped, "published");
    const ungroupedArch = byStatus(grouped.ungrouped, "archived");
    const draftCount = draftGroups.length + ungroupedDrafts.length;
    const pubCount = pubGroups.length + ungroupedPub.length;
    const archCount = archGroups.length + ungroupedArch.length;
    const topicCount = draftCount + pubCount;
    if (elements.totalLessonCount) elements.totalLessonCount.textContent = String(topicCount);
    if (elements.draftLessonCount) elements.draftLessonCount.textContent = String(draftCount);
    if (elements.publishedLessonCount) elements.publishedLessonCount.textContent = String(pubCount);
    if (elements.publicLessonCount) elements.publicLessonCount.textContent = String(state.pendingProgress.length);
    setTabCount("tabCountPublished", pubCount);
    setTabCount("tabCountDraft", draftCount);
    setTabCount("tabCountArchived", archCount);

    renderTopicTab(elements.draftLessonList, draftGroups, ungroupedDrafts, "No draft topics yet. Bite-size lessons live inside their topic.", "fa-regular fa-file-edit");
    renderTopicTab(elements.publishedLessonList, pubGroups, ungroupedPub, "No lessons yet. Publish a topic to see it here.", "fa-solid fa-rocket");
    renderTopicTab(elements.archivedLessonList, archGroups, ungroupedArch, "Nothing archived. Archived topics rest here.", "fa-solid fa-box-archive");

    var badge = document.getElementById("topicCountBadge");
    if (badge) badge.textContent = topicCount + " Topic" + (topicCount === 1 ? "" : "s");
    refreshAssignBadges();
    updateBulkUI();
  }

  window.__alRenderLessonLists = function () { renderLessonHome(); };

  async function loadLessons() {
    const { data: lessons, error } = await window.supabase
      .from("lessons")
      .select("*")
      .eq("created_by", state.user.uid)
      .order("updated_at", { ascending: false })
      .limit(120);

    if (error) {
      console.error("Error loading lessons:", error);
      state.lessons = [];
      renderLessonHome();
      setActionFeedback("Unable to load your lessons. Please refresh to try again.", "error");
      return;
    }

    state.lessons = (lessons || []).map(function (lesson) {
      return Object.assign({ id: lesson.id }, lesson);
    });

    renderLessonHome();
  }

  async function loadPendingProgress() {
    const { data: attempts, error } = await window.supabase
      .from("lesson_attempts")
      .select("*")
      .eq("created_by_uid", state.user.uid)
      .in("status", ["in_progress", "pending_review"])
      .order("started_at", { ascending: false })
      .limit(60);

    if (error) {
      console.error("Error loading pending progress:", error);
      state.pendingProgress = [];
      if (elements.pendingProgressList) {
        elements.pendingProgressList.innerHTML = "<div class='empty-illustration'><i class='fa-solid fa-triangle-exclamation' aria-hidden='true'></i><p class='status-note'>Unable to load student progress right now.</p></div>";
      }
      return;
    }

    state.pendingProgress = (attempts || []).map(function (attempt) {
      return {
        id: attempt.id,
        lessonId: attempt.lesson_id,
        lessonTitle: attempt.lesson_title || "Unknown Lesson",
        studentName: attempt.student_name || attempt.user_email || "Unknown",
        userEmail: attempt.user_email || "",
        submittedAt: attempt.started_at || attempt.updated_at || null,
        status: attempt.status
      };
    });
  }

  async function initializeProfessor(user) {
    state.user = user;

    const { data: userData, error: userError } = await window.supabase
      .from("user_profiles")
      .select("*")
      .eq("id", state.user.uid)
      .single();

    if (userError || !userData) {
      console.error("User profile not found:", userError);
      state.lessons = [];
      state.pendingProgress = [];
      renderLessonHome();
      setActionFeedback("User profile not found. Please contact an administrator.", "error");
      return;
    }

    const role = String(userData.role || "student").toLowerCase();
    if (role !== "teacher" && role !== "professor") {
      window.location.href = role === "student" ? "student-dashboard.html" : "/";
      return;
    }

    if (elements.createLessonBtn) {
      elements.createLessonBtn.addEventListener("click", function () { createTopicAndGo(); });
    }

    bindDrawerChrome();
    bindSelectChrome();

    // Try to restore cached data instantly for snappy feel
    restoreCacheAndRender();

    // Then fetch fresh data in parallel
    await Promise.all([
      loadLessons(),
      loadSeries(),
      loadPendingProgress()
    ]);
    renderLessonHome();
  }

  (async function initializeWithSupabase() {
    try {
      const supabaseClient = window.supabase;
      if (!supabaseClient) {
        console.error("Teacher lesson home: supabase client not found");
        renderLessonHome();
        setActionFeedback("Authentication not available. Please refresh.", "error");
        return;
      }

      const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();

      if (sessionError || !session || !session.user) {
        console.warn("Teacher lesson home: no valid session, redirecting to login");
        window.location.href = "login.html";
        return;
      }

      const user = {
        uid: session.user.id,
        email: session.user.email || "",
        displayName: session.user.user_metadata?.full_name || session.user.user_metadata?.name || ""
      };

      initializeProfessor(user).catch(function (error) {
        console.error("Teacher lesson home initialize error:", error);
        if (elements.publishedLessonList) {
          elements.publishedLessonList.innerHTML = "<div class='empty-illustration'><i class='fa-solid fa-triangle-exclamation'></i><p class='status-note'>Unable to load lessons right now.</p></div>";
        }
      });
    } catch (err) {
      console.error("Teacher lesson home supabase init error:", err);
      if (elements.publishedLessonList) {
        elements.publishedLessonList.innerHTML = "<div class='empty-illustration'><i class='fa-solid fa-triangle-exclamation'></i><p class='status-note'>Unable to load lessons right now.</p></div>";
      }
    }
  })();
})();