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
    selecting: false,
    drawer: { kind: null, id: null },
    drawerSections: [],
    drawerSectionId: ""
  };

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
      // Auto-dismiss toast so confirmations never linger .  but long enough to read.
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
      window.location.href = "teacherSeries-build.html?seriesId=" + encodeURIComponent(s.id) + "&new=1&v=20260924h";
    } catch (e) {
      console.error(e);
      setActionFeedback("Unable to create lesson topic right now.", "error");
      if (elements.createLessonBtn) elements.createLessonBtn.disabled = false;
    }
  }

  function renderCards(container, items, emptyText, iconClass, showCreateCta) {
    if (!container) return;

    if (!items.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<div class='empty-icon-badge'><i class='" + sanitizeIconClass(iconClass) + "' aria-hidden='true'></i></div>"
        + "<h4>No Lessons Found</h4>"
        + "<p>" + escapeHtml(emptyText) + " Lessons you author will appear here with codes, series tags, and review actions.</p>"
        + (showCreateCta ? "<button type='button' class='empty-cta' data-create-lesson><i class='fa-solid fa-plus' aria-hidden='true'></i>Create Your First Lesson</button>" : "")
        + "</div>";
      if (showCreateCta) {
        var cta = container.querySelector("[data-create-lesson]");
        if (cta) cta.addEventListener("click", function () { createTopicAndGo(); });
      }
      return;
    }

    container.innerHTML = items.map(function (item) {
      const sectionCount = Array.isArray(item.lesson_content) ? item.lesson_content.length : 0;
      const isLesson = item.id && !item.attemptId;
      const cardStatus = isLesson ? String(item.status || "draft").toLowerCase() : "pending";
      const cardLabel = escapeHtml(item.title || (isLesson ? "Untitled Lesson" : "Unknown Lesson"));
      const questionCount = (function () {
        if (!isLesson || !Array.isArray(item.lesson_content)) return 0;
        return item.lesson_content.filter(function (x) {
          return x && x.interaction && String(x.interaction.type || "none") !== "none";
        }).length;
      })();
      const emptyDraft = isLesson && String(item.status || "draft").toLowerCase() === "draft"
        && sectionCount === 0 && (!item.title || /untitled/i.test(item.title || ""));
      if (!isLesson) {
        return ""
          + "<article class='lesson-home-item attempt-card" + (emptyDraft ? " is-empty-draft" : "") + "' data-status='" + escapeHtml(cardStatus) + "'>"
          + "<div class='lesson-card-cover' aria-hidden='true'><i class='fa-solid fa-code cover-glyph' aria-hidden='true'></i></div>"
          + "<div class='card-top-row'><span style='display:inline-flex;align-items:center;gap:8px;'><span class='topic-icon'><i class='fa-solid fa-code' aria-hidden='true'></i></span></span><span class='card-arrow' aria-hidden='true'>→</span></div>"
          + "<div class='lesson-card-main'>"
          + "<h4>" + escapeHtml(item.title || "Unknown Lesson") + "</h4>"
          + "<p class='lesson-meta'>Student: " + escapeHtml(item.studentName || item.userEmail || "Unknown") + "</p>"
          + "<p class='lesson-meta'>Lesson: " + escapeHtml(item.lessonTitle || "Unknown Lesson") + "</p>"
          + "<p class='lesson-meta'>Submitted: " + escapeHtml(formatDate(item.submittedAt)) + "</p>"
          + "</div>"
          + "<div class='card-actions'><button type='button' class='mini-btn accent progress-review-btn' data-id='" + escapeHtml(item.id) + "' aria-label='Review attempt: " + cardLabel + "'><i class='fa-solid fa-eye' aria-hidden='true'></i>Review</button></div>"
          + "</article>";
      }
      var cover = "cover-" + stableCoverIndex(item.id || item.title);
      return ""
        + "<article class='lesson-home-item library-card " + cover + (emptyDraft ? " is-empty-draft" : "") + "' data-status='" + escapeHtml(cardStatus) + "' data-drawer-lesson='" + escapeHtml(item.id || "") + "' role='button' tabindex='0' aria-label='Open details for " + cardLabel + "'>"
        + "<div class='card-cover lesson-card-cover " + cover + "' aria-hidden='true'><i class='fa-solid fa-code' aria-hidden='true'></i></div>"
        + "<input type='checkbox' class='select-box' data-select-lesson='" + escapeHtml(item.id || "") + "' aria-label='Select " + cardLabel + "'>"
        + "<div class='card-body lesson-card-main'>"
        + "<h4 class='library-title'>" + escapeHtml(item.title || "Untitled Lesson") + "</h4>"
        + "<p class='library-desc'>" + sectionCount + " Lessons &bull; " + questionCount + " Questions</p>"
        + "<p class='library-meta'><span>" + escapeHtml(fmtShort(item.updated_at)) + "</span></p>"
        + "<span class='assign-badges' data-assign-for='lesson:" + escapeHtml(item.id || "") + "'></span>"
        + "<div class='card-actions'><button type='button' class='mini-btn lesson-preview-btn' data-preview-lesson-id='" + escapeHtml(item.id || "") + "' data-preview-series-id='" + escapeHtml(item.series_id || "") + "' aria-label='Preview as student: " + cardLabel + "'><i class='fa-solid fa-eye' aria-hidden='true'></i>Preview</button></div>"
        + "</div>"
        + "</article>";
    }).join("");

    container.querySelectorAll(".lesson-edit-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const lessonId = button.getAttribute("data-id") || "";
        const seriesId = button.getAttribute("data-series") || "";
        window.location.href = "teacherLesson-create.html?lessonId=" + encodeURIComponent(lessonId) + "&v=20260924h"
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
          if (lesson && Array.isArray(lesson.lesson_content) && lesson.lesson_content.length && window.AssemblyLabQuizPlan) {
            var content = lesson.lesson_content;
            var label = lesson.title || "Lesson";
            if (window.AssemblyLabQuizPlan.openModal({
              title: "Generate quiz \u2014 " + label,
              subtitle: content.length + " lesson slide" + (content.length === 1 ? "" : "s") + " from this lesson will be used as source material.",
              quizTitle: label + " Quiz",
              material: lessonContentToMaterial(content),
              sourceLessonId: lessonId,
              fromSeries: false,
              offline: function (plan) { return offlineQuizFromLessonContent(content, plan); }
            })) return;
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
      danger: true
        });
        if (!ok) return;
        applyLessonStatusLocal([lessonId], "archived");
        renderLessonHome();
        setActionFeedback("Lesson archived.", "success");
        try {
          const { error } = await window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", lessonId);
          if (error) throw error;
        } catch (e) {
          console.error("Archive failed:", e);
          await reloadLibrary();
          setActionFeedback("Unable to archive right now.", "error");
        }
      });
    });

    container.querySelectorAll(".progress-review-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const attemptId = button.getAttribute("data-id") || "";
        window.location.href = "teacherLesson-progress.html?attemptId=" + encodeURIComponent(attemptId);
      });
    });

    container.querySelectorAll("[data-preview-lesson-id]").forEach(function (button) {
      button.addEventListener("click", function (e) {
        try { e.stopPropagation(); } catch (err) {}
        openLessonPreview(button.getAttribute("data-preview-lesson-id") || "", button.getAttribute("data-preview-series-id") || "");
      });
    });

    bindSeriesActions(container);

    if (typeof window.__alApplyLessonFilter === "function") {
      try { window.__alApplyLessonFilter(); } catch (e) {}
    }
  }

  // ---- Lesson Detail Drawer (outline + students) ----

  function fmtShort(value) {
    if (!value) return ". ";
    try {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return ". ";
      return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    } catch (e) { return ". "; }
  }

  // ---- Topics-first rendering: bites live in the drawer, cards stay clean ----
  function stableCoverIndex(key) {
    var s = String(key || "");
    var h = 0;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h) % 4;
  }
  function seriesCardHTML(group) {
    var s = group.series;
    var bites = group.bites || [];
    var status = String(s.status || "draft");
    var totalQ = bites.reduce(function (n, b) { return n + countQuestions(b); }, 0);
    var emptyDraft = String(status).toLowerCase() === "draft" && !bites.length && (!s.title || /untitled/i.test(s.title));
    var cover = "cover-" + stableCoverIndex(s.id || s.title);
    return ""
      + "<article class='lesson-home-item series-group library-card " + cover + "' data-status='" + escapeHtml(status.toLowerCase()) + "' data-drawer-series='" + escapeHtml(s.id) + "' role='button' tabindex='0' aria-label='Open details for " + escapeHtml(s.title || "Untitled Topic") + "'>"
      + "<div class='card-cover lesson-card-cover " + cover + "' aria-hidden='true'><i class='fa-solid fa-book-open' aria-hidden='true'></i></div>"
      + "<input type='checkbox' class='select-box' data-select-series='" + escapeHtml(s.id) + "' aria-label='Select " + escapeHtml(s.title || "Untitled Topic") + "'>"
      + "<div class='card-body lesson-card-main'>"
      + "<h4 class='library-title'>" + escapeHtml(s.title || "Untitled Topic") + "</h4>"
      + "<p class='library-desc'>" + bites.length + " Lessons &bull; " + totalQ + " Questions</p>"
      + "<p class='library-meta'><span>" + escapeHtml(fmtShort(s.updated_at)) + "</span></p>"
      + "<span class='assign-badges' data-assign-for='series:" + escapeHtml(s.id) + "'></span>"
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
    return "<div class='ltable-head' role='row' aria-hidden='true'><span class='c-check'></span><span>Topic Title</span><span>Lesson</span><span>Modified</span><span></span></div>";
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
      + "<span class='c-title' role='cell'><span class='topic-icon " + iconTone + "'><i class='fa-solid fa-book-open' aria-hidden='true'></i></span><span>" + escapeHtml(s.title || "Untitled Topic") + "</span><span class='assign-badges' data-assign-for='series:" + escapeHtml(s.id) + "'></span></span>"
      + "<span class='c-struct c-meta' role='cell'>" + bites.length + (bites.length === 1 ? " lesson" : " lessons") + "</span>"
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
      + "<span class='c-title' role='cell'><span class='topic-icon'><i class='fa-solid fa-code' aria-hidden='true'></i></span><span>" + escapeHtml(item.title || "Untitled Lesson") + "</span><span class='assign-badges' data-assign-for='lesson:" + escapeHtml(item.id || "") + "'></span></span>"
      + "<span class='c-struct c-meta' role='cell'>1 lesson</span>"
      + "<span class='c-modified c-meta' role='cell'>" + escapeHtml(fmtShort(item.updated_at)) + "</span>"
      + "<span class='c-actions' role='cell'><button type='button' class='row-chevron' data-drawer-lesson='" + escapeHtml(item.id || "") + "' aria-label='Open details'>›</button></span>"
      + "</div>";
  }

  function renderTableTab(container, groups, ungrouped, emptyText, iconClass, showCreateCta) {
    if (!container) return;
    if (!groups.length && !ungrouped.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<div class='empty-icon-badge'><i class='" + sanitizeIconClass(iconClass) + "' aria-hidden='true'></i></div>"
        + "<h4>No Lesson Topics Yet</h4>"
        + "<p>" + escapeHtml(emptyText) + "</p>"
        + (showCreateCta ? "<button type='button' class='empty-cta' data-create-lesson><i class='fa-solid fa-plus' aria-hidden='true'></i>Create Your First Lesson</button>" : "")
        + "</div>";
      if (showCreateCta) {
        var cta = container.querySelector("[data-create-lesson]");
        if (cta) cta.addEventListener("click", function () { createTopicAndGo(); });
      }
      return;
    }
    var mainGroups = groups.filter(function (g) { return !isEmptyDraftSeries(g.series, g.bites); });
    var emptyGroups = groups.filter(function (g) { return isEmptyDraftSeries(g.series, g.bites); });
    var html = "<div class='ltable' role='table'>" + tableHeadHTML()
      + mainGroups.map(seriesRowHTML).join("")
      + ungrouped.map(lessonRowHTML).join("") + "</div>";
    if (emptyGroups.length) {
      html += "<details class='empty-drafts'><summary>Empty drafts (" + emptyGroups.length + ") .  untitled topics with no lessons</summary>"
        + "<div class='ltable' role='table'>" + emptyGroups.map(seriesRowHTML).join("") + "</div></details>";
    }
    container.innerHTML = html;
    bindSeriesActions(container);
    if (typeof window.__alApplyLessonFilter === "function") {
      try { window.__alApplyLessonFilter(); } catch (e) {}
    }
  }

  function renderTopicTab(container, groups, ungrouped, emptyText, iconClass, showCreateCta) {
    if (currentView() === "table") {
      renderTableTab(container, groups, ungrouped, emptyText, iconClass, showCreateCta);
      return;
    }
    if (!container) return;
    if (!groups.length && !ungrouped.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<div class='empty-icon-badge'><i class='" + sanitizeIconClass(iconClass) + "' aria-hidden='true'></i></div>"
        + "<h4>No Lesson Topics Yet</h4>"
        + "<p>" + escapeHtml(emptyText) + "</p>"
        + (showCreateCta ? "<button type='button' class='empty-cta' data-create-lesson><i class='fa-solid fa-plus' aria-hidden='true'></i>Create Your First Lesson</button>" : "")
        + "</div>";
      if (showCreateCta) {
        var cta = container.querySelector("[data-create-lesson]");
        if (cta) cta.addEventListener("click", function () { createTopicAndGo(); });
      }
      return;
    }
    container.innerHTML = groups.map(seriesCardHTML).join("");
    if (ungrouped.length) {
      var temp = document.createElement("div");
      renderCards(temp, ungrouped, "", iconClass, showCreateCta);
      while (temp.firstChild) container.appendChild(temp.firstChild);
    }
    var ghost = document.createElement("button");
    ghost.type = "button";
    ghost.className = "lesson-home-item ghost-add-card";
    ghost.setAttribute("data-create-lesson", "");
    ghost.setAttribute("aria-label", "Create new topic");
    ghost.innerHTML = "<i class='fa-solid fa-plus' aria-hidden='true'></i><span>New topic</span>";
    ghost.addEventListener("click", function () { if (state.selecting) return; createTopicAndGo(); });
    container.appendChild(ghost);
    bindSeriesActions(container);
    if (typeof window.__alApplyLessonFilter === "function") {
      try { window.__alApplyLessonFilter(); } catch (e) {}
    }
  }

  function bindSeriesActions(container) {
    // Whole-card click (and keyboard) opens the detail drawer. Guarded .  safe to call twice.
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
      body: restore ? "Selected items go back to drafts." : "Topics archive together with their lessons. Find them anytime in the Archive tab.",
      confirmText: label,
      danger: !restore
    });
    if (!proceed) return;
    var toMoveBits = biteIds.concat(lessonIds);
    var toMoveStatus = restore ? "draft" : "archived";
    applySeriesStatusLocal(seriesIds, toMoveStatus);
    applyLessonStatusLocal(toMoveBits, toMoveStatus);
    setSelectMode(false);
    renderLessonHome();
    setActionFeedback(restore ? "Restored to drafts." : "Archived.", "success");
    try {
      var sb2 = window.supabase;
      var moveJobs = [];
      if (seriesIds.length) moveJobs.push(sb2.from("lesson_series").update(restore ? { status: "draft", is_active: false } : { status: "archived", is_active: false }).in("id", seriesIds).then(function (r) { if (r.error) throw r.error; }));
      if (toMoveBits.length) moveJobs.push(sb2.from("lessons").update(restore ? { status: "draft", is_active: false } : { status: "archived", is_active: false }).in("id", toMoveBits).then(function (r) { if (r.error) throw r.error; }));
      await Promise.all(moveJobs);
    } catch (e) {
      console.error(e);
      await reloadLibrary();
      setActionFeedback("Bulk action failed. Please try again.", "error");
    }
  }

  // Permanent delete helpers. Assignments cascade; quizzes keep working
  // (provenance nulls out). Bites that students have touched can't be deleted:
  // lesson_progress / lesson_attempts / lesson_feedback reference lessons(id)
  // with the default NO ACTION FK, so Postgres rejects the delete (23503).
  // Those rows stay archived and are reported, never lost.
  async function tryDeleteLesson(id) {
    const { error } = await window.supabase.from("lessons").delete().eq("id", id);
    if (error) throw error;
  }

  // Force delete (migration 027): the student rows that block a plain delete
  // (lesson_progress / lesson_attempts / lesson_feedback, NO ACTION FKs) are
  // counted first so the confirm dialog can say exactly what will be removed.
  async function lessonRecordTotals(ids) {
    var list = (ids || []).filter(Boolean);
    if (!list.length) return { progress: 0, attempts: 0, feedback: 0, total: 0 };
    try {
      const { data, error } = await window.supabase.rpc("lesson_record_counts", { p_lesson_ids: list });
      if (error) throw error;
      var d = data || {};
      var progress = Number(d.progress || 0);
      var attempts = Number(d.attempts || 0);
      var feedback = Number(d.feedback || 0);
      return { progress: progress, attempts: attempts, feedback: feedback, total: progress + attempts + feedback };
    } catch (e) {
      console.error("Record count failed:", e);
      return { progress: 0, attempts: 0, feedback: 0, total: 0, unknown: true };
    }
  }

  async function forceDeleteLesson(id) {
    const { error } = await window.supabase.rpc("delete_lesson_force", { p_lesson_id: id });
    if (error) throw error;
  }

  // Takes precomputed totals (see lessonRecordTotals) and asks before student
  // work is destroyed. Returns true to force-delete; false keeps today's
  // behaviour (the protected lessons stay archived instead).
  async function confirmRecordRemoval(totals) {
    if (!totals || totals.unknown || !totals.total) return false;
    var parts = [];
    if (totals.progress) parts.push(totals.progress + " progress entr" + (totals.progress === 1 ? "y" : "ies"));
    if (totals.attempts) parts.push(totals.attempts + " submission" + (totals.attempts === 1 ? "" : "s"));
    if (totals.feedback) parts.push(totals.feedback + " feedback");
    return await confirmDialog({
      title: "Delete student records too?",
      body: "Students have already worked on this: " + parts.join(", ") + ". Those records are removed with the lesson and cannot be recovered. Choose Cancel to keep the lesson archived instead.",
      confirmText: "Delete everything",
      danger: true
    });
  }

  // Surfaced in the first confirm dialog when the force-delete RPCs are missing,
  // so a silent "it didn't delete" never happens again.
  function forceDeleteUnavailableNote(totals) {
    return (totals && totals.unknown)
      ? " Heads up: the force-delete helper (migration 027) is not installed, so lessons students have worked on can only be archived."
      : "";
  }

  // ---- Local state helpers: optimistic updates so archive/publish/delete
  // feel instant. The server stays authoritative: any failure reloads truth.
  function applyLessonStatusLocal(ids, status) {
    var set = {};
    (ids || []).forEach(function (id) { set[String(id)] = true; });
    state.lessons.forEach(function (l) { if (set[String(l.id)]) l.status = status; });
  }
  function applySeriesStatusLocal(ids, status) {
    var set = {};
    (ids || []).forEach(function (id) { set[String(id)] = true; });
    state.series.forEach(function (s) { if (set[String(s.id)]) s.status = status; });
  }
  function removeLessonsLocal(ids) {
    var set = {};
    (ids || []).forEach(function (id) { set[String(id)] = true; });
    state.lessons = state.lessons.filter(function (l) { return !set[String(l.id)]; });
  }
  function removeSeriesLocal(ids) {
    var set = {};
    (ids || []).forEach(function (id) { set[String(id)] = true; });
    state.series = state.series.filter(function (s) { return !set[String(s.id)]; });
  }
  async function reloadLibrary() {
    await Promise.all([loadLessons(), loadSeries()]);
    renderLessonHome();
  }
  // Parallel delete with a single batched archive fallback for rows that
  // cannot be deleted (e.g. student records block them via RLS).
  async function deleteLessonsParallel(ids, force) {
    var list = (ids || []).slice();
    if (!list.length) return { goneIds: [], keptIds: [] };
    var outcomes = await Promise.all(list.map(function (id) {
      var attempt = force ? forceDeleteLesson(id) : tryDeleteLesson(id);
      return attempt.then(
        function () { return { id: id, ok: true }; },
        function () { return { id: id, ok: false }; }
      );
    }));
    var keptIds = outcomes.filter(function (o) { return !o.ok; }).map(function (o) { return o.id; });
    var goneIds = outcomes.filter(function (o) { return o.ok; }).map(function (o) { return o.id; });
    if (keptIds.length) {
      const { error } = await window.supabase.from("lessons").update({ status: "archived", is_active: false }).in("id", keptIds);
      if (error) throw error;
    }
    return { goneIds: goneIds, keptIds: keptIds };
  }

  async function deleteSeriesEverywhere(seriesId, biteIds, force) {
    var res = await deleteLessonsParallel(biteIds, force);
    // A bite students have touched can't be deleted (lesson_progress /
    // lesson_attempts / lesson_feedback FK with NO ACTION). When that happens
    // the topic is KEPT (archived) rather than deleted: lessons.series_id is
    // `on delete set null`, so removing the series would orphan the surviving
    // bite and it would show up in the Archive tab as a standalone lesson.
    if (res.keptIds.length) {
      const { error } = await window.supabase.from("lesson_series").update({ status: "archived", is_active: false }).eq("id", seriesId);
      if (error) console.error(error);
      return { gone: res.goneIds.length, kept: res.keptIds.length, seriesGone: false, keptIds: res.keptIds };
    }
    try {
      const { error } = await window.supabase.from("lesson_series").delete().eq("id", seriesId);
      if (error) throw error;
      return { gone: res.goneIds.length, kept: 0, seriesGone: true, keptIds: [] };
    } catch (e) {
      await window.supabase.from("lesson_series").update({ status: "archived", is_active: false }).eq("id", seriesId);
      return { gone: res.goneIds.length, kept: 0, seriesGone: false, keptIds: [] };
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
    var t = selectedTargets();
    var recTotals = await lessonRecordTotals(t.biteIds.concat(t.lessonIds));
    var go = await confirmDialog({
      title: "Permanently delete " + n + " selected item" + (n === 1 ? "" : "s") + "?",
      body: "This cannot be undone." + forceDeleteUnavailableNote(recTotals),
      confirmText: "Delete",
      danger: true
    });
    if (!go) return;
    var force = await confirmRecordRemoval(recTotals);
    var snapLessons = {};
    state.lessons.forEach(function (l) { snapLessons[String(l.id)] = l; });
    var snapSeries = {};
    state.series.forEach(function (s) { snapSeries[String(s.id)] = s; });
    removeLessonsLocal(t.biteIds.concat(t.lessonIds));
    removeSeriesLocal(t.seriesIds);
    setSelectMode(false);
    renderLessonHome();
    setActionFeedback("Deleting...", "ok");
    try {
      var gone = 0, kept = 0;
      var restoreKeptBite = function (bid) {
        var l = snapLessons[String(bid)];
        if (l) { l.status = "archived"; state.lessons.push(l); }
      };
      var seriesOutcomes = await Promise.all(t.seriesIds.map(function (sid) {
        var bites = [];
        t.biteIds.forEach(function (bid) {
          var l = snapLessons[String(bid)];
          if (l && String(l.series_id || "") === String(sid)) bites.push(bid);
        });
        return deleteSeriesEverywhere(sid, bites, force).then(function (r) { return { sid: sid, r: r }; });
      }));
      seriesOutcomes.forEach(function (o) {
        gone += o.r.gone + (o.r.seriesGone ? 1 : 0);
        kept += o.r.kept + (o.r.seriesGone ? 0 : 1);
        (o.r.keptIds || []).forEach(restoreKeptBite);
        if (!o.r.seriesGone && snapSeries[String(o.sid)]) {
          snapSeries[String(o.sid)].status = "archived";
          state.series.push(snapSeries[String(o.sid)]);
        }
      });
      var lidOutcomes = await Promise.all(t.lessonIds.map(function (lid) {
        return (force ? forceDeleteLesson(lid) : tryDeleteLesson(lid)).then(
          function () { return { id: lid, ok: true }; },
          function () { return { id: lid, ok: false }; }
        );
      }));
      var lidFailed = lidOutcomes.filter(function (o) { return !o.ok; }).map(function (o) { return o.id; });
      gone += lidOutcomes.length - lidFailed.length;
      if (lidFailed.length) {
        const { error: archErr } = await window.supabase.from("lessons").update({ status: "archived", is_active: false }).in("id", lidFailed);
        if (archErr) throw archErr;
        lidFailed.forEach(restoreKeptBite);
        kept += lidFailed.length;
      }
      setActionFeedback(
        kept ? ("Deleted " + gone + ". Kept " + kept + " with student records \u2014 still archived inside their topic.") : ("Deleted " + gone + " item" + (gone === 1 ? "" : "s") + "."),
        "success"
      );
      renderLessonHome();
    } catch (e) {
      console.error(e);
      setActionFeedback("Delete failed. Please try again.", "error");
      await reloadLibrary();
    }
  }

  async function publishSeries(seriesId) {
    if (!seriesId) return;
    var found = groupLessons().groups.filter(function (g) { return String(g.series.id) === String(seriesId); })[0];
    if (!found) return;
    if (!found.bites.length) {
      setActionFeedback("Add at least one lesson before publishing this topic.", "error");
      return;
    }
    if (!window.AssemblyLabSeries || typeof window.AssemblyLabSeries.publishTopicWithLessons !== "function") {
      setActionFeedback("Publishing is unavailable right now. Please reload.", "error");
      return;
    }
    try {
      setActionFeedback("Publishing topic...", "ok");
      // One shared cascade: publishes the topic and every lesson in it that
      // passes the readiness bar, and names the ones that do not instead of
      // refusing the whole topic (which is what left lessons silently draft).
      var res = await window.AssemblyLabSeries.publishTopicWithLessons(seriesId);
      applySeriesStatusLocal([seriesId], "published");
      applyLessonStatusLocal((res.published || []).map(function (p) { return p.id; }), "published");
      renderLessonHome();
      var summary = window.AssemblyLabSeries.publishSummaryText
        ? window.AssemblyLabSeries.publishSummaryText(res)
        : "Topic published.";
      setActionFeedback(res.skipped && res.skipped.length ? summary : summary + " Post it to a section to make it visible.",
        res.skipped && res.skipped.length ? "error" : "success");
    } catch (e) {
      console.error(e);
      await reloadLibrary();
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
      preview: document.getElementById("drawerPreviewBtn"),
      publish: document.getElementById("drawerPublishBtn"),
      quiz: document.getElementById("drawerQuizBtn"),
      assign: document.getElementById("drawerAssignBtn"),
      archive: document.getElementById("drawerArchiveBtn"),
      restore: document.getElementById("drawerRestoreBtn"),
      sectionFilter: document.getElementById("lessonDrawerSectionFilter"),
      paneStudents: document.getElementById("drawerPaneStudents"),
      rosterSummary: document.getElementById("drawerRosterSummary"),
      roster: document.getElementById("drawerRoster"),
      origin: document.getElementById("drawerOriginLine")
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
    state.drawerSectionId = "";
    renderDrawer();
    showDrawer(true);
  }

  function openDrawerLesson(id) {
    state.drawer = { kind: "lesson", id: id };
    state.drawerSectionId = "";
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

  function isCtxArchived(ctx) {
    if (!ctx) return false;
    var st = ctx.kind === "series" ? String((ctx.series && ctx.series.status) || "draft") : String((ctx.lesson && ctx.lesson.status) || "draft");
    return st.toLowerCase() === "archived";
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
    if (d.origin) d.origin.innerHTML = "";
    var pubLabel = d.publish.querySelector("span");
    if (pubLabel) pubLabel.textContent = String(status).toLowerCase() === "published" ? "Unpublish" : "Publish";
    if (d.archive) d.archive.innerHTML = String(status).toLowerCase() === "archived"
      ? "<i class='fa-solid fa-trash' aria-hidden='true'></i>Delete"
      : "<i class='fa-solid fa-box-archive' aria-hidden='true'></i>Archive";
    var archived = isCtxArchived(ctx);
    if (d.restore) d.restore.hidden = !archived;
    if (d.archive && archived) d.archive.innerHTML = "<i class='fa-solid fa-trash' aria-hidden='true'></i>Delete";
    [["edit", "Restore to edit"], ["publish", "Restore to change status"], ["quiz", "Restore to create quiz"], ["assign", "Restore to post"]].forEach(function (pair) {
      var btn = d[pair[0]];
      if (!btn) return;
      btn.disabled = archived;
      btn.setAttribute("aria-disabled", archived ? "true" : "false");
      btn.title = archived ? pair[1] : "";
      btn.style.opacity = archived ? "0.55" : "";
    });
    var statusLower = String(status || "draft").toLowerCase();
    var isDraft = statusLower !== "published" && !archived;
    if (d.assign && !archived) {
      d.assign.disabled = isDraft;
      d.assign.setAttribute("aria-disabled", isDraft ? "true" : "false");
      d.assign.title = isDraft ? "Publish before assigning to class" : "";
      d.assign.style.opacity = isDraft ? "0.55" : "";
    }
    // Students class list is the only pane .  load it right away
    d.rosterSummary.innerHTML = "";
    d.roster.innerHTML = "<p class='status-note'>Loading class list...</p>";
    loadDrawerRoster();
  }

  // Origin line for the drawer: name the sections this topic/lesson was
  // posted to (parity with the quiz drawer's "Posted to:" line).
  async function paintDrawerOrigin(d, classIds) {
    if (!d.origin) return;
    if (!classIds || !classIds.length) { d.origin.innerHTML = ""; return; }
    try {
      var res = await window.supabase.from("classes").select("id,title").in("id", classIds);
      var titles = (res.data || []).map(function (c) { return c.title || "Section"; });
      d.origin.innerHTML = titles.length
        ? "<p class='status-note lesson-origin-line'><i class='fa-solid fa-users' aria-hidden='true'></i>Posted to: " + titles.map(escapeHtml).join(", ") + "</p>"
        : "";
    } catch (e) { d.origin.innerHTML = ""; }
  }

  function paintLessonSectionFilter() {
    var d = drawerEls();
    if (!d.sectionFilter) return;
    var sections = state.drawerSections || [];
    d.sectionFilter.innerHTML = "<option value=''>All sections</option>" + sections.map(function (s) {
      return "<option value='" + escapeHtml(s.id) + "'>" + escapeHtml(s.title) + "</option>";
    }).join("");
    d.sectionFilter.value = state.drawerSectionId || "";
    d.sectionFilter.disabled = sections.length < 2;
  }
  async function restoreDrawerItem() {
    var ctx = drawerContext();
    if (!ctx || !isCtxArchived(ctx)) return;
    try {
      if (ctx.kind === "series") {
        var biteIds = (ctx.bites || []).map(function (b) { return b.id; }).filter(Boolean);
        applySeriesStatusLocal([ctx.series.id], "draft");
        if (biteIds.length) applyLessonStatusLocal(biteIds, "draft");
        renderLessonHome();
        renderDrawer();
        setActionFeedback("Topic restored to drafts.", "success");
        var sb2 = window.supabase;
        var jobs = [sb2.from("lesson_series").update({ status: "draft", is_active: false }).eq("id", ctx.series.id)];
        if (biteIds.length) jobs.push(sb2.from("lessons").update({ status: "draft", is_active: false }).in("id", biteIds));
        var res = await Promise.all(jobs);
        res.forEach(function (r) { if (r && r.error) throw r.error; });
      } else {
        applyLessonStatusLocal([ctx.lesson.id], "draft");
        renderLessonHome();
        renderDrawer();
        setActionFeedback("Lesson restored to drafts.", "success");
        var up = await window.supabase.from("lessons").update({ status: "draft", is_active: false }).eq("id", ctx.lesson.id);
        if (up.error) throw up.error;
      }
      await reloadLibrary();
      renderLessonHome();
      renderDrawer();
    } catch (e) { console.error(e); setActionFeedback("Could not restore.", "error"); }
  }
  async function loadDrawerRoster() {
    var d = drawerEls();
    var ctx = drawerContext();
    if (!ctx) return;
    d.roster.innerHTML = "<p class='status-note'>Loading class list...</p>";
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
      paintDrawerOrigin(d, classIds);
      if (!classIds.length) {
        state.drawerSections = [];
        state.drawerSectionId = "";
        paintLessonSectionFilter();
        d.roster.innerHTML = "<p class='status-note'>Not posted to any section yet. Post it from the Sections page to see students here.</p>";
        return;
      }
      try {
        var cRes = await sb.from("classes").select("id,title").in("id", classIds);
        state.drawerSections = ((cRes && cRes.data) || []).map(function (c) { return { id: String(c.id), title: c.title || "Section" }; })
          .sort(function (a, b) { return a.title.localeCompare(b.title); });
      } catch (e) { state.drawerSections = []; }
      if (state.drawerSectionId && !state.drawerSections.some(function (s) { return String(s.id) === String(state.drawerSectionId); })) state.drawerSectionId = "";
      paintLessonSectionFilter();
      var activeClassIds = state.drawerSectionId ? [state.drawerSectionId] : classIds;
      var mRes = await sb.from("class_students").select("student_id,class_id").in("class_id", activeClassIds);
      if (mRes.error) throw mRes.error;
      var studentIds = [...new Set((mRes.data || []).map(function (r) { return r.student_id; }).filter(Boolean))];
      if (!studentIds.length) {
        d.roster.innerHTML = "<p class='status-note'>Sections have no enrolled students yet.</p>";
        return;
      }
      var profiles = {};
      var photos = {};
      try {
        var pRes = await sb.from("user_profiles").select("id,firstname,lastname,email,profilePhotoUrl,profilePhotoDataUrl").in("id", studentIds);
        (pRes.data || []).forEach(function (p) {
          profiles[p.id] = p;
          var url = p.profilePhotoUrl || p.profilePhotoDataUrl || "";
          if (url) photos[p.id] = url;
        });
      } catch (e) {
        var fbRes = await sb.from("user_profiles").select("id,firstname,lastname,email").in("id", studentIds);
        (fbRes.data || []).forEach(function (p) { profiles[p.id] = p; });
      }
      var prRes = await sb.from("lesson_progress").select("student_id,lesson_id,completed,progress_percent").in("student_id", studentIds).in("lesson_id", biteIds.length ? biteIds : ["00000000-0000-0000-0000-000000000000"]);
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
        var st = done >= total && total > 0 ? ["done", "Completed"] : (done > 0 ? ["progress", "In Progress"] : ["todo", "Not Started"]);
        if (st[0] === "done") doneCount++;
        var url = photos[sid] || "";
        var avatar = url
          ? "<span class='avatar-circle' aria-hidden='true'><img src='" + escapeHtml(url) + "' alt='' loading='lazy'></span>"
          : "<span class='avatar-circle' aria-hidden='true'>" + escapeHtml(String(name).trim().split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase() || "?") + "</span>";
        return { name: name, avatar: avatar, st: st, done: done, pct: pct };
      }).sort(function (a, b) { return b.pct - a.pct; });
      var pctAll = studentIds.length ? Math.round((doneCount / studentIds.length) * 100) : 0;
      d.rosterSummary.innerHTML = "<span class='roster-summary'>" + doneCount + "/" + studentIds.length + " Students Completed (" + pctAll + "%)</span>";
      d.roster.innerHTML = "<table class='roster-table'><thead><tr><th>Student</th><th>Status</th><th>Progress</th></tr></thead><tbody>"
        + rows.map(function (r) {
          return "<tr><td><span style='display:inline-flex;align-items:center;gap:8px;'>" + r.avatar + escapeHtml(r.name) + "</span></td>"
            + "<td><span class='roster-pill " + r.st[0] + "'>" + r.st[1] + "</span></td>"
            + "<td>" + r.pct + "% &bull; " + r.done + "/" + total + " lessons</td></tr>";
        }).join("") + "</tbody></table>";
    } catch (e) {
      console.error(e);
      d.roster.innerHTML = "<p class='status-note'>Unable to load class list right now.</p>";
    }
  }

  async function toggleDrawerStatus() {
    var ctx = drawerContext();
    if (!ctx) return;
    if (isCtxArchived(ctx)) { setActionFeedback("Restore to change status.", "error"); return; }
    var isSeries = ctx.kind === "series";
    var cur = isSeries ? String(ctx.series.status || "draft") : String(ctx.lesson.status || "draft");
    var toPublished = cur.toLowerCase() !== "published";
    try {
      if (isSeries) {
        if (toPublished) { await publishSeries(ctx.series.id); }
        else {
          applySeriesStatusLocal([ctx.series.id], "draft");
          renderLessonHome();
          renderDrawer();
          setActionFeedback("Topic unpublished.", "success");
          const { error } = await window.supabase.from("lesson_series").update({ status: "draft", is_active: false }).eq("id", ctx.series.id);
          if (error) { await reloadLibrary(); throw error; }
        }
      } else {
        applyLessonStatusLocal([ctx.lesson.id], toPublished ? "published" : "draft");
        renderLessonHome();
        renderDrawer();
        setActionFeedback(toPublished ? "Lesson published." : "Lesson unpublished.", "success");
        const { error } = await window.supabase.from("lessons").update(
          toPublished ? { status: "published", is_active: true } : { status: "draft", is_active: false }
        ).eq("id", ctx.lesson.id);
        if (error) { await reloadLibrary(); throw error; }
      }
      renderDrawer();
    } catch (e) {
      console.error(e);
      await reloadLibrary();
      setActionFeedback("Unable to change status right now.", "error");
    }
  }

  // ---- Generate-quiz plan modal (teacher sets total + per-type counts) ----
  function lessonContentToMaterial(content) {
    return (Array.isArray(content) ? content : []).map(function (section, index) {
      if (!section) return "";
      var parts = ["Lesson " + (index + 1) + ": " + String(section.title || "")];
      if (section.content) parts.push(String(section.content));
      var inter = section.interaction || {};
      if (inter.prompt) parts.push("Question: " + String(inter.prompt));
      if (Array.isArray(inter.options) && inter.options.length) parts.push("Options: " + inter.options.join(" | "));
      if (inter.codeTemplate) parts.push("Code: " + String(inter.codeTemplate));
      if (inter.answer) parts.push("Answer: " + String(inter.answer));
      return parts.filter(Boolean).join("\n");
    }).filter(Boolean).join("\n\n");
  }

  // Offline fallback: deterministic multiple choice and short answer only.
  // True/false and fill-in-the-blank coding items need the AI key, so the
  // notice says so and nothing fails silently.
  function offlineQuizFromLessonContent(content, plan) {
    var all = window.AssemblyLabGenerator ? window.AssemblyLabGenerator.lessonToQuizQuestions(content) : [];
    var types = (plan && plan.types) || {};
    var wantMc = types.mc != null ? types.mc : (plan ? plan.total : 5);
    var wantSa = types.sa || 0;
    var out = [];
    var mcAdded = 0;
    var saAdded = 0;
    all.forEach(function (q) {
      if (!q) return;
      if (q.type === "multiple-choice") {
        if (mcAdded >= wantMc) return;
        out.push(q);
        mcAdded++;
        return;
      }
      if (q.type === "code-snippet") {
        if (saAdded >= wantSa) return;
        var answer = String(q.answer || q.correctAnswer || "").trim();
        if (!answer) return;
        out.push({
          id: (q.id || "sa") + "_" + (saAdded + 1),
          type: "short-answer",
          prompt: String(q.prompt || ""),
          points: 1,
          options: [],
          correctIndex: 0,
          answer: answer,
          gradingMode: "keyword"
        });
        saAdded++;
      }
    });
    var bits = [];
    if (mcAdded) bits.push(mcAdded + " multiple-choice");
    if (saAdded) bits.push(saAdded + " short-answer");
    var gaps = [];
    if (types.tf) gaps.push("true/false");
    if (types.code) gaps.push("coding");
    var notice = "AI not configured — added " + (bits.join(" and ") || "0") + " item" + ((mcAdded + saAdded) === 1 ? "" : "s")
      + (gaps.length ? ". " + gaps.join(" and ") + " items still need the AI key." : ".");
    return { questions: out, notice: notice };
  }

  // Draft a quiz from the open topic/lesson (teacher sets the plan first).
  async function genDrawerQuiz() {
    var ctx = drawerContext();
    if (!ctx) return;
    try {
      var isSeries = ctx.kind === "series";
      var ids = isSeries
        ? ctx.bites.map(function (b) { return b.id; })
        : [ctx.lesson.id];
      if (!ids.length) { setActionFeedback("Add at least one lesson before generating a quiz.", "error"); return; }
      var content = [];
      var contentRes = await window.supabase.from("lessons").select("id,title,lesson_content").in("id", ids);
      if (contentRes.error) throw contentRes.error;
      (contentRes.data || []).forEach(function (row) {
        if (row && Array.isArray(row.lesson_content)) content = content.concat(row.lesson_content);
      });
      if (!content.length) { setActionFeedback("No quiz-able content in this topic yet.", "error"); return; }

      var label = isSeries ? (ctx.series.title || "Topic") : (ctx.lesson.title || "Lesson");
      if (window.AssemblyLabQuizPlan && window.AssemblyLabQuizPlan.openModal({
        title: "Generate quiz \u2014 " + label,
        subtitle: content.length + " lesson slide" + (content.length === 1 ? "" : "s") + " from all lessons will be used as source material.",
        quizTitle: label + " Quiz",
        material: lessonContentToMaterial(content),
        sourceSeriesId: isSeries ? ctx.series.id : null,
        sourceLessonId: isSeries ? null : ctx.lesson.id,
        fromSeries: isSeries,
        offline: function (plan) { return offlineQuizFromLessonContent(content, plan); }
      })) return;

      // Helper unavailable: keep the previous deterministic behaviour.
      var qs = window.AssemblyLabGenerator.lessonToQuizQuestions(content);
      if (!qs.length) { setActionFeedback("No quiz-able content in this topic yet.", "error"); return; }
      sessionStorage.setItem("al_generated_quiz", JSON.stringify({ title: label + " Quiz", questions: qs }));
      try { sessionStorage.setItem("al_generated_source", isSeries ? ctx.series.id : ctx.lesson.id); } catch (e) {}
      window.location.href = "teacherQuiz-create.html?fromSeries=1";
    } catch (e) { setActionFeedback("Quiz draft failed.", "error"); }
  }

  function openLessonPreview(id, seriesId) {
    var lessonId = String(id || "").trim();
    if (!lessonId) return;
    var url = "lesson-take.html?lessonId=" + encodeURIComponent(lessonId);
    var sid = String(seriesId || "").trim();
    if (sid) url += "&seriesId=" + encodeURIComponent(sid);
    url += "&preview=teacher";
    window.open(url, "_blank", "noopener");
  }
  function openSeriesPreview(seriesId) {
    var sid = String(seriesId || "").trim();
    if (!sid) return;
    window.open("series-take.html?seriesId=" + encodeURIComponent(sid) + "&preview=teacher", "_blank", "noopener");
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
    if (d.edit) d.edit.addEventListener("click", function () {
      var ctx = drawerContext();
      if (!ctx) return;
      if (isCtxArchived(ctx)) { setActionFeedback("Restore to edit this.", "error"); return; }
      if (ctx.kind === "series") window.location.href = "teacherSeries-build.html?seriesId=" + encodeURIComponent(ctx.series.id) + "&v=20260924h";
      else window.location.href = "teacherLesson-create.html?lessonId=" + encodeURIComponent(ctx.lesson.id) + "&v=20260924h" + (ctx.lesson.series_id ? "&seriesId=" + encodeURIComponent(ctx.lesson.series_id) : "");
    });
    if (d.preview) d.preview.addEventListener("click", function () {
      var ctx = drawerContext();
      if (!ctx) return;
      if (ctx.kind === "series") {
        openSeriesPreview(ctx.series.id);
      } else {
        openLessonPreview(ctx.lesson.id, ctx.lesson.series_id);
      }
    });
    if (d.publish) d.publish.addEventListener("click", function () {
      var ctx = drawerContext();
      if (isCtxArchived(ctx)) { setActionFeedback("Restore to change status.", "error"); return; }
      toggleDrawerStatus();
    });
    if (d.quiz) d.quiz.addEventListener("click", function () {
      if (isCtxArchived(drawerContext())) { setActionFeedback("Restore to create quiz.", "error"); return; }
      genDrawerQuiz();
    });
    if (d.assign) d.assign.addEventListener("click", function () {
      var ctx = drawerContext();
      if (!ctx) return;
      if (isCtxArchived(ctx)) { setActionFeedback("Restore to post this.", "error"); return; }
      var st = ctx.kind === "series" ? String((ctx.series && ctx.series.status) || "draft") : String((ctx.lesson && ctx.lesson.status) || "draft");
      if (st.toLowerCase() !== "published") { setActionFeedback("Publish this before assigning to class.", "error"); return; }
      if (ctx.kind === "series") window.location.href = "professor-sections.html?seriesId=" + encodeURIComponent(ctx.series.id);
      else window.location.href = "professor-sections.html?lessonId=" + encodeURIComponent(ctx.lesson.id);
    });
    if (d.restore && !d.restore.dataset.bound) {
      d.restore.dataset.bound = "1";
      d.restore.addEventListener("click", function () { restoreDrawerItem(); });
    }
    if (d.sectionFilter && !d.sectionFilter.dataset.bound) {
      d.sectionFilter.dataset.bound = "1";
      d.sectionFilter.addEventListener("change", function () {
        state.drawerSectionId = String(d.sectionFilter.value || "");
        loadDrawerRoster();
      });
    }
    if (d.archive) d.archive.addEventListener("click", async function () {
      var ctx = drawerContext();
      if (!ctx) return;
      var alreadyArchived = (ctx.kind === "series" ? String(ctx.series.status || "") : String(ctx.lesson.status || "")).toLowerCase() === "archived";
      if (alreadyArchived) {
        var forceTargets = ctx.kind === "series" ? ctx.bites.map(function (b) { return b.id; }) : [ctx.lesson.id];
        var recTotals = await lessonRecordTotals(forceTargets);
        if (!await confirmDialog({
          title: "Permanently delete this " + (ctx.kind === "series" ? "topic and all its lessons" : "lesson") + "?",
          body: "This cannot be undone." + forceDeleteUnavailableNote(recTotals),
          confirmText: "Delete",
          danger: true
        })) return;
        var force = await confirmRecordRemoval(recTotals);
        try {
          if (ctx.kind === "series") {
            var delBites = ctx.bites.map(function (b) { return b.id; });
            var delSeries = ctx.series;
            var snapBites = ctx.bites.slice();
            removeLessonsLocal(delBites);
            removeSeriesLocal([delSeries.id]);
            closeDrawer();
            renderLessonHome();
            var r = await deleteSeriesEverywhere(delSeries.id, delBites, force);
            (r.keptIds || []).forEach(function (bid) {
              for (var i = 0; i < snapBites.length; i++) {
                if (String(snapBites[i].id) === String(bid)) { snapBites[i].status = "archived"; state.lessons.push(snapBites[i]); }
              }
            });
            if (!r.seriesGone) { delSeries.status = "archived"; state.series.push(delSeries); }
            renderLessonHome();
            setActionFeedback(r.kept ? ("Topic kept in Archive \u2014 " + r.kept + " lesson(s) have student records and can't be removed.") : "Topic deleted.", "success");
          } else {
            var doomed = ctx.lesson;
            removeLessonsLocal([doomed.id]);
            closeDrawer();
            renderLessonHome();
            try { await (force ? forceDeleteLesson(doomed.id) : tryDeleteLesson(doomed.id)); setActionFeedback("Lesson deleted.", "success"); }
            catch (eDelete) {
              const { error: archErr } = await window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", doomed.id);
              if (archErr) throw archErr;
              doomed.status = "archived";
              state.lessons.push(doomed);
              renderLessonHome();
              setActionFeedback("Has student records .  kept archived instead.", "success");
            }
          }
        } catch (e) {
          console.error(e);
          await reloadLibrary();
          setActionFeedback("Delete failed. Please try again.", "error");
        }
        return;
      }
      if (!await confirmDialog({
        title: "Archive this " + (ctx.kind === "series" ? "topic and all its lessons" : "lesson") + "?",
        body: "Find it anytime in the Archive tab. You can restore it from there.",
        confirmText: "Archive",
        danger: true
      })) return;
      var archBiteIds = ctx.kind === "series" ? ctx.bites.map(function (b) { return b.id; }) : [];
      if (ctx.kind === "series") {
        applySeriesStatusLocal([ctx.series.id], "archived");
        applyLessonStatusLocal(archBiteIds, "archived");
      } else {
        applyLessonStatusLocal([ctx.lesson.id], "archived");
      }
      setActionFeedback("Archived.", "success");
      closeDrawer();
      renderLessonHome();
      try {
        var archJobs = [];
        if (ctx.kind === "series") {
          archJobs.push(window.supabase.from("lesson_series").update({ status: "archived", is_active: false }).eq("id", ctx.series.id).then(function (r) { if (r.error) throw r.error; }));
          if (archBiteIds.length) archJobs.push(window.supabase.from("lessons").update({ status: "archived", is_active: false }).in("id", archBiteIds).then(function (r) { if (r.error) throw r.error; }));
        } else {
          archJobs.push(window.supabase.from("lessons").update({ status: "archived", is_active: false }).eq("id", ctx.lesson.id).then(function (r) { if (r.error) throw r.error; }));
        }
        await Promise.all(archJobs);
      } catch (e) {
        console.error(e);
        await reloadLibrary();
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
  // Assignment badges never change from this page (assigning happens in
  // Sections / class detail), so fetch once per page load and repaint from
  // cache on every re-render instead of refetching every time.
  var assignBadgeCache = null; // { key, byTarget }
  function invalidateAssignBadges() { assignBadgeCache = null; }
  if (typeof window !== "undefined") { window.__alInvalidateAssignBadges = invalidateAssignBadges; }
  function paintAssignBadges(nodes, byTarget, byTargetIds) {
    nodes.forEach(function (n) {
      var key = String(n.getAttribute("data-assign-for") || "");
      var list = byTarget[key] || [];
      // Section ids live on the card/row so the toolbar section filter can
      // hide whole cards rather than just the badge span.
      var host = n.closest ? (n.closest(".lesson-home-item, .ltable-row") || n) : n;
      var idList = (byTargetIds && byTargetIds[key]) || [];
      if (idList.length) host.setAttribute("data-section-ids", idList.join(" "));
      else host.removeAttribute("data-section-ids");
      if (!list.length) {
        n.textContent = "";
        n.classList.remove("has-tags");
        return;
      }
      n.classList.remove("assign-none");
      n.classList.add("has-tags");
      n.innerHTML = list.slice(0, 3).map(function (t) {
        return "<span class='assign-tag'>" + escapeHtml(t) + "</span>";
      }).join("") + (list.length > 3 ? "<span class='assign-none'>+" + (list.length - 3) + "</span>" : "");
    });
    if (typeof window.__alApplyLessonFilter === "function") {
      try { window.__alApplyLessonFilter(); } catch (e) {}
    }
  }

  // Fill the toolbar's section filter with the sections this teacher's lessons
  // are actually posted to, preserving the active choice when possible.
  function paintLessonSectionOptions(classIds, titles) {
    var sel = document.getElementById("lessonSectionFilter");
    if (!sel) return;
    var current = String(window.__alLessonSectionFilter || sel.value || "");
    var list = (classIds || []).map(function (id) {
      return { id: id, title: (titles && titles[id]) || "Section" };
    }).sort(function (a, b) { return a.title.localeCompare(b.title); });
    sel.innerHTML = "<option value=''>All sections</option>" + list.map(function (s) {
      return "<option value='" + escapeHtml(s.id) + "'>" + escapeHtml(s.title) + "</option>";
    }).join("");
    var stillThere = list.some(function (s) { return String(s.id) === current; });
    sel.value = stillThere ? current : "";
    sel.disabled = list.length < 2;
    if (!stillThere) window.__alLessonSectionFilter = "";
  }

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
      var key = "s:" + seriesIds.slice().sort().join(",") + "|l:" + lessonIds.slice().sort().join(",");
      if (assignBadgeCache && assignBadgeCache.key === key) {
        paintAssignBadges(nodes, assignBadgeCache.byTarget, assignBadgeCache.byTargetIds);
        paintLessonSectionOptions(assignBadgeCache.classIds, assignBadgeCache.titles);
        return;
      }
      var settled = await Promise.all([
        seriesIds.length
          ? window.supabase.from("lesson_assignments").select("series_id,lesson_id,class_id").in("series_id", seriesIds)
          : Promise.resolve({ data: [] }),
        lessonIds.length
          ? window.supabase.from("lesson_assignments").select("series_id,lesson_id,class_id").in("lesson_id", lessonIds)
          : Promise.resolve({ data: [] })
      ]);
      var links = (settled[0].data || []).concat(settled[1].data || []);
      var classIds = [...new Set(links.map(function (r) { return r.class_id; }).filter(Boolean))];
      var titles = {};
      if (classIds.length) {
        var cRes = await window.supabase.from("classes").select("id,title").in("id", classIds);
        (cRes.data || []).forEach(function (c) { titles[c.id] = c.title || "Section"; });
      }
      var byTarget = {};
      var byTargetIds = {};
      links.forEach(function (r) {
        var t = titles[r.class_id];
        if (!t) return;
        var k = r.series_id ? "series:" + r.series_id : (r.lesson_id ? "lesson:" + r.lesson_id : null);
        if (!k) return;
        (byTarget[k] = byTarget[k] || []);
        if (byTarget[k].indexOf(t) === -1) byTarget[k].push(t);
        var ids = (byTargetIds[k] = byTargetIds[k] || []);
        if (r.class_id && ids.indexOf(r.class_id) === -1) ids.push(r.class_id);
      });
      assignBadgeCache = { key: key, byTarget: byTarget, byTargetIds: byTargetIds, classIds: classIds, titles: titles };
      paintAssignBadges(nodes, byTarget, byTargetIds);
      paintLessonSectionOptions(classIds, titles);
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

    renderTopicTab(elements.draftLessonList, draftGroups, ungroupedDrafts, "No draft topics yet. Lessons live inside their topic.", "fa-regular fa-file-edit", true);
    renderTopicTab(elements.publishedLessonList, pubGroups, ungroupedPub, "No lessons yet. Publish a topic to see it here.", "fa-solid fa-rocket", true);
    renderTopicTab(elements.archivedLessonList, archGroups, ungroupedArch, "Nothing archived. Archived topics rest here.", "fa-solid fa-box-archive", false);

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
      setActionFeedback("Unable to load your lessons. Please refresh to try again.", "error");
      return;
    }

    state.lessons = (lessons || []).map(function (lesson) {
      return Object.assign({ id: lesson.id }, lesson);
    });
  }

  async function loadPendingProgress() {
    const { data: attempts, error } = await window.supabase
      .from("lesson_attempts")
      .select("id,lesson_id,lesson_title,student_name,user_email,started_at,updated_at,status")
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
      .select("id,role")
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
    if (role !== "teacher" && role !== "professor" && role !== "guest") {
      window.location.href = role === "student" ? "student-home.html" : "/";
      return;
    }

    if (elements.createLessonBtn) {
      elements.createLessonBtn.addEventListener("click", function () { createTopicAndGo(); });
    }

    bindDrawerChrome();
    bindSelectChrome();

    // Skeleton-first: never paint cached cards as real content (stale cache
    // flashed false cards on refresh). Skeletons show until fresh data renders.
    [elements.draftLessonList, elements.publishedLessonList, elements.archivedLessonList, elements.pendingProgressList].forEach(box => {
      if (box && (!box.innerHTML.trim() || box.querySelector('.empty-illustration'))) {
        box.innerHTML = '<div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div>'.repeat(2);
      }
    });

    // Then fetch fresh data in parallel (was already parallel, now with skeleton)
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