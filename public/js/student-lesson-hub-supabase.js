(function () {
  const elements = {
    librarySearchInput: document.getElementById("librarySearchInput"),
    libraryFilterSelect: document.getElementById("libraryFilterSelect"),
    refreshLibraryBtn: document.getElementById("refreshLibraryBtn"),
    assessmentLibraryEmpty: document.getElementById("assessmentLibraryEmpty"),
    emptyCta: document.getElementById("emptyBrowseBtn"),
    libraryCountBadge: document.getElementById("libraryCountBadge"),
    // One group per status. Each holds its own card grid and count badge.
    groupNew: document.getElementById("groupNew"),
    groupRecent: document.getElementById("groupRecent"),
    groupCompleted: document.getElementById("groupCompleted"),
    listNew: document.getElementById("listNew"),
    listRecent: document.getElementById("listRecent"),
    listCompleted: document.getElementById("listCompleted"),
    countNew: document.getElementById("countNew"),
    countRecent: document.getElementById("countRecent"),
    countCompleted: document.getElementById("countCompleted")
  };

  const state = {
    user: null,
    // One display list: lessons with progress (tracked) + lessons/series/quizzes
    // posted to the student's sections (untracked). See buildLibraryItems.
    libraryItems: []
  };

  /* Errors used to be written into the inline join-code feedback line. The join
     panel is gone, so every message goes through the dialog instead. */
  function ensureHubErrorModal() {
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
      + "<h3 id='lessonJoinErrorTitle' class='lesson-join-error-title'>Something went wrong</h3>"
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

  // Single error surface for the hub. The inline join-code feedback line is
  // gone with the join panel, so this dialog is the only place messages land —
  // including the sign-in and profile failures below.
  function showHubError(reasonText, titleText) {
    const modal = ensureHubErrorModal();
    if (!modal) return;

    const titleEl = modal.querySelector("#lessonJoinErrorTitle");
    if (titleEl) titleEl.textContent = String(titleText || "Something went wrong");

    const messageEl = modal.querySelector("#lessonJoinErrorMessage");
    if (messageEl) {
      messageEl.textContent = String(reasonText || "Please try again.");
    }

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

  // `withCta` hides the "Join a class" action: it only makes sense when the
  // student genuinely has no lessons, not when a search/filter matched nothing
  // or the library failed to load.
  function setEmptyState(title, desc, withCta) {
    var titleEl = document.getElementById("libraryEmptyTitle");
    var descEl = document.getElementById("libraryEmptyDesc");
    if (titleEl) titleEl.textContent = title || "No Lessons Found";
    if (descEl) descEl.textContent = desc || "";
    if (elements.emptyCta) elements.emptyCta.style.display = withCta ? "" : "none";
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

  // ---- Library item model -------------------------------------------------
  // The page used to have a separate "My Section feed" panel listing what the
  // teacher posted, while the library showed only lessons the student had
  // started. They are merged into one list so there is a single surface, and
  // nothing the teacher posts becomes unreachable.
  //
  // kind: 'lesson' | 'series' | 'quiz'
  // tracked: the student has a lesson_progress row (drives the stat strip)
  const COVER_GLYPH = { lesson: "fa-book-open", series: "fa-layer-group", quiz: "fa-circle-question" };
  const KIND_META = {
    // No "Self-paced" label: it said nothing about the lesson. A lesson shows
    // its last-opened date instead, and nothing at all when it has neither.
    lesson: { icon: "fa-regular fa-clock", label: "" },
    series: { icon: "fa-solid fa-layer-group", label: "Topic" },
    quiz: { icon: "fa-solid fa-circle-question", label: "Quiz" }
  };

  function lessonHref(id) { return "lesson-take.html?lessonId=" + encodeURIComponent(String(id || "")); }
  function seriesHref(id) { return "series-take.html?seriesId=" + encodeURIComponent(String(id || "")); }
  function quizHref(id) { return "quiz-take.html?quiz=" + encodeURIComponent(String(id || "")); }

  function trackedLesson(item) {
    var game = (item.progress_data && item.progress_data.gamification) || {};
    return {
      kind: "lesson",
      tracked: true,
      showProgress: true,
      coverKey: String(item.lesson_id || ""),
      title: String(item.lesson_title || "Untitled Lesson"),
      description: "",
      href: lessonHref(item.lesson_id),
      progressPercent: Number(item.progress_percent || 0) || 0,
      completed: Boolean(item.completed),
      xp: Number(game.xp || 0) || 0,
      lastAccessed: Number(new Date(item.last_accessed_at || 0)) || 0,
      lastAccessedLabel: formatLastAccessed(item.last_accessed_at)
    };
  }

  function seriesItem(s) {
    return {
      kind: "series",
      tracked: false,
      showProgress: false,
      coverKey: "series:" + String(s.id),
      title: String(s.title || "Untitled topic"),
      description: String(s.description || ""),
      href: seriesHref(s.id),
      progressPercent: 0,
      completed: false,
      xp: 0,
      lastAccessed: 0,
      lastAccessedLabel: ""
    };
  }

  // A teacher can post a whole topic (series) or a single lesson. Lessons that
  // belong to a posted topic are represented by that topic, so the student sees
  // and opens the topic rather than a lone lesson inside it.
  //
  // lessonSeriesMap (lesson id -> series id) is supplied by the caller, because
  // a lesson_progress row does not record which topic the lesson came from.
  function buildLibraryItems(progressData, assignments, lessonSeriesMap) {
    var postedSeriesList = ((assignments && assignments.series) || []).filter(function (s) {
      return s && s.id;
    });
    var postedSeriesIds = {};
    var postedSeriesById = {};
    postedSeriesList.forEach(function (s) {
      postedSeriesIds[String(s.id)] = true;
      postedSeriesById[String(s.id)] = s;
    });
    var map = lessonSeriesMap || {};

    var tracked = (progressData || []).map(trackedLesson).filter(function (item) {
      return Boolean(item.coverKey);
    });

    // Group tracked lessons that belong to a posted topic under that topic.
    var rolledUp = {};
    var trackedStandalone = [];
    tracked.forEach(function (item) {
      var seriesId = map[item.coverKey];
      if (seriesId && postedSeriesIds[seriesId]) {
        (rolledUp[seriesId] = rolledUp[seriesId] || []).push(item);
      } else {
        trackedStandalone.push(item);
      }
    });

    var trackedSeries = Object.keys(rolledUp).map(function (seriesId) {
      var members = rolledUp[seriesId];
      var item = seriesItem(postedSeriesById[seriesId]);
      var sum = members.reduce(function (acc, m) { return acc + (Number(m.progressPercent) || 0); }, 0);
      var latest = members.reduce(function (acc, m) { return Math.max(acc, m.lastAccessed || 0); }, 0);
      item.tracked = true;
      // Progress for a topic is the average across the lessons inside it that
      // the student has actually opened.
      item.showProgress = true;
      item.progressPercent = Math.round(sum / members.length);
      item.completed = members.every(function (m) { return m.completed; });
      item.xp = members.reduce(function (acc, m) { return acc + (Number(m.xp) || 0); }, 0);
      item.lastAccessed = latest;
      item.lastAccessedLabel = latest ? formatLastAccessed(latest) : "";
      return item;
    });

    // Posted lessons: covered by their topic card when that topic is posted.
    var seen = {};
    tracked.forEach(function (item) { seen[item.coverKey] = true; });
    var postedLessons = ((assignments && assignments.lessons) || []).filter(function (l) {
      if (!l || !l.id) return false;
      if (seen[String(l.id)]) return false;
      var seriesId = l.series_id ? String(l.series_id) : "";
      if (seriesId && postedSeriesIds[seriesId]) return false;
      return true;
    }).map(function (l) {
      return {
        kind: "lesson",
        tracked: false,
        showProgress: false,
        coverKey: String(l.id),
        title: String(l.title || "Untitled Lesson"),
        description: String(l.description || ""),
        href: lessonHref(l.id),
        progressPercent: 0,
        completed: false,
        xp: 0,
        lastAccessed: 0,
        lastAccessedLabel: ""
      };
    });

    // Topics with no progress yet, plus any already rolled up above.
    var postedSeries = postedSeriesList.filter(function (s) {
      return !rolledUp[String(s.id)];
    }).map(seriesItem);

    var postedQuizzes = ((assignments && assignments.quizzes) || []).filter(function (q) {
      return q && q.id;
    }).map(function (q) {
      return {
        kind: "quiz",
        tracked: false,
        showProgress: false,
        coverKey: "quiz:" + String(q.id),
        title: String(q.title || "Untitled quiz"),
        description: String(q.description || ""),
        href: quizHref(q.id),
        progressPercent: 0,
        completed: false,
        xp: 0,
        lastAccessed: 0,
        lastAccessedLabel: "",
        dueLabel: q.dueAt ? formatLastAccessed(q.dueAt) : ""
      };
    });

    var all = trackedStandalone
      .concat(trackedSeries, postedLessons, postedSeries, postedQuizzes);

    // trackedStandalone is what the old stat strip counted; kept for callers
    // that need the raw progress rows.
    return { tracked: trackedStandalone.concat(trackedSeries), all: all };
  }

  async function loadLessonSeriesMap(progressRows) {
    var ids = (progressRows || []).map(function (row) {
      return String((row && row.lesson_id) || "");
    }).filter(Boolean);
    if (!ids.length) return {};
    try {
      const { data, error } = await window.supabase
        .from("lessons")
        .select("id,series_id")
        .in("id", ids);
      if (error) throw error;
      var map = {};
      (data || []).forEach(function (l) {
        if (l && l.id && l.series_id) map[String(l.id)] = String(l.series_id);
      });
      return map;
    } catch (error) {
      // Not fatal: without the map, lessons simply stay standalone rather than
      // being rolled up into their topic.
      console.warn("Could not resolve lesson topics:", error);
      return {};
    }
  }

  function itemDescription(item) {
    if (item.description) return item.description;
    if (item.kind === "series") return "A series of lessons from your teacher.";
    if (item.kind === "quiz") return "A quiz assigned to your section.";
    if (item.tracked) {
      if (item.completed) return "Lesson completed. Review anytime to reinforce your skills.";
      if ((Number(item.progressPercent || 0) || 0) > 0) return "Pick up right where you left off and keep building your skills.";
    }
    return "Posted to your section. Start it to begin tracking your progress.";
  }

  function itemCta(item) {
    if (item.kind === "series") return "Open series";
    if (item.kind === "quiz") return "Take quiz";
    if (item.completed) return "Review lesson";
    return (Number(item.progressPercent || 0) || 0) > 0 ? "Continue lesson" : "Start lesson";
  }

  // Shown only for items that actually carry progress: individual tracked
  // lessons, and topics rolled up from them. An untouched posted item has none.
  function itemProgressHtml(item) {
    if (!item.showProgress) return "";
    var progress = Math.max(0, Math.min(100, Math.round(Number(item.progressPercent || 0) || 0)));
    var status = item.completed ? "Done" : (progress > 0 ? "In progress" : "Not started");
    return "<div class='progress-row'><span>" + progress + "% completed</span><span>" + status + "</span></div>"
      + "<div class='library-progress-track'><span class='library-progress-fill' style='width:" + progress + "%'></span></div>";
  }

  function itemMetaHtml(item) {
    var meta = KIND_META[item.kind] || KIND_META.lesson;
    var parts = [];
    if (meta.label) {
      parts.push("<span><i class='" + meta.icon + "' aria-hidden='true'></i> " + meta.label + "</span>");
    }
    if (item.kind === "lesson" && item.lastAccessedLabel) {
      parts.push("<span><i class='fa-regular fa-calendar' aria-hidden='true'></i> " + escHubHtml(item.lastAccessedLabel) + "</span>");
    }
    if (item.dueLabel) {
      parts.push("<span><i class='fa-regular fa-calendar' aria-hidden='true'></i> Due " + escHubHtml(item.dueLabel) + "</span>");
    }
    if (!parts.length) return "";
    return "<p class='library-meta'>" + parts.join("") + "</p>";
  }

  // The whole card is the link: there is no action button, so the card has to
  // carry the navigation. The aria-label names the action + title, because the
  // link's content alone (title + description + meta) reads as a run-on.
  function renderCardHtml(item) {
    var cover = "cover-" + stableCoverIndex(item.coverKey || item.title);
    var glyph = COVER_GLYPH[item.kind] || COVER_GLYPH.lesson;
    return ""
      + "<a class='library-card' href='" + item.href + "' aria-label='"
      + escHubHtml(itemCta(item) + ": " + item.title) + "'>"
      + "<div class='card-cover " + cover + "' aria-hidden='true'><i class='fa-solid " + glyph + "'></i></div>"
      + "<div class='card-body'>"
      + "<h3 class='library-title'>" + escHubHtml(item.title) + "</h3>"
      + "<p class='library-desc'>" + escHubHtml(itemDescription(item)) + "</p>"
      + itemProgressHtml(item)
      + itemMetaHtml(item)
      + "</div>"
      + "</a>";
  }

  // ---- Rails ---------------------------------------------------------------
  // One step = one card + the gap, so an arrow press lands on a card edge and
  // the CSS scroll-snap stays satisfied. The gap is read from the computed
  // style rather than hardcoded, so the CSS stays the single source of truth.
  function railStep(rail) {
    var card = rail.querySelector(".library-card");
    if (!card) return rail.clientWidth;
    var gap = parseFloat(window.getComputedStyle(rail).columnGap) || 0;
    return card.getBoundingClientRect().width + gap;
  }

  function railButtons(railId) {
    return document.querySelectorAll('.rail-arrow-btn[data-rail="' + railId + '"]');
  }

  // Arrows are disabled at the ends, and when the rail does not overflow at all.
  function updateRailButtons(rail) {
    if (!rail) return;
    var max = rail.scrollWidth - rail.clientWidth;
    var overflow = max > 2;
    railButtons(rail.id).forEach(function (btn) {
      var dir = Number(btn.getAttribute("data-dir")) || 1;
      if (!overflow) { btn.disabled = true; return; }
      btn.disabled = dir < 0 ? rail.scrollLeft <= 2 : rail.scrollLeft >= max - 2;
    });
  }

  function wireRails() {
    document.querySelectorAll(".lesson-rail").forEach(function (rail) {
      if (rail.dataset.railWired === "1") {
        updateRailButtons(rail);
        return;
      }
      rail.dataset.railWired = "1";
      rail.addEventListener("scroll", function () { updateRailButtons(rail); }, { passive: true });
      updateRailButtons(rail);
    });

    document.querySelectorAll(".rail-arrow-btn[data-rail]").forEach(function (btn) {
      if (btn.dataset.railBtnWired === "1") return;
      btn.dataset.railBtnWired = "1";
      btn.addEventListener("click", function () {
        var rail = document.getElementById(btn.getAttribute("data-rail"));
        if (!rail) return;
        var dir = Number(btn.getAttribute("data-dir")) || 1;
        try {
          rail.scrollBy({ left: dir * railStep(rail), behavior: "smooth" });
        } catch (e) {
          rail.scrollLeft += dir * railStep(rail);
        }
      });
    });
  }

  if (!window.__lessonRailsResizeWired) {
    window.__lessonRailsResizeWired = true;
    window.addEventListener("resize", function () {
      document.querySelectorAll(".lesson-rail").forEach(updateRailButtons);
    });
  }

  // Every item belongs to exactly one group, so the page never shows the same
  // lesson twice:
  //   new       everything posted and not opened (includes series + quizzes)
  //   recent    opened, not finished, newest first
  //   completed finished lessons
  function groupItems(items) {
    var groups = { new: [], recent: [], completed: [] };
    items.forEach(function (item) {
      if (!item.tracked) { groups.new.push(item); return; }
      if (item.completed) { groups.completed.push(item); return; }
      groups.recent.push(item);
    });
    // "Recent" means most recently opened first.
    groups.recent.sort(function (a, b) {
      return (Number(b.lastAccessed || 0) || 0) - (Number(a.lastAccessed || 0) || 0);
    });
    groups.completed.sort(function (a, b) {
      return (Number(b.lastAccessed || 0) || 0) - (Number(a.lastAccessed || 0) || 0);
    });
    return groups;
  }

  const GROUP_SECTIONS = [
    {
      key: "new", section: "groupNew", list: "listNew", count: "countNew",
      emptyTitle: "Nothing new right now",
      emptyCopy: "Lessons your teacher posts to your section will appear here.",
      emptyIcon: "fa-solid fa-bullhorn"
    },
    {
      key: "recent", section: "groupRecent", list: "listRecent", count: "countRecent",
      emptyTitle: "Nothing in progress",
      emptyCopy: "Start a lesson and it will appear here so you can pick up where you left off.",
      emptyIcon: "fa-solid fa-clock-rotate-left"
    },
    {
      key: "completed", section: "groupCompleted", list: "listCompleted", count: "countCompleted",
      emptyTitle: "Nothing completed yet",
      emptyCopy: "Finish a lesson and it will appear here, ready to review.",
      emptyIcon: "fa-solid fa-circle-check"
    }
  ];

  // Same empty-state markup the dashboard panels use
  // (css/dashboard.css .dashboard-empty-state--panel): a centered icon tile,
  // a title, and one line of copy.
  function groupEmptyHtml(group) {
    return "<div class='dashboard-empty-state dashboard-empty-state--panel'>"
      + "<span class='dashboard-empty-icon' aria-hidden='true'><i class='" + group.emptyIcon + "'></i></span>"
      + "<strong>" + escHubHtml(group.emptyTitle) + "</strong>"
      + "<span class='dashboard-empty-copy'>" + escHubHtml(group.emptyCopy) + "</span>"
      + "</div>";
  }

  function skeletonHtml() {
    return "<div class='skel-card'><span class='skel skel-ln' aria-hidden='true'></span><span class='skel skel-ln' style='width:70%' aria-hidden='true'></span></div>";
  }

  // Empties every group into its empty state. The panels stay visible; the
  // empty state inside each rail carries the message.
  function clearGroups() {
    GROUP_SECTIONS.forEach(function (g) {
      if (elements[g.list]) {
        elements[g.list].innerHTML = groupEmptyHtml(g);
        elements[g.list].hidden = false;
      }
      if (elements[g.count]) elements[g.count].textContent = "0";
    });
  }

  function showSkeletons() {
    GROUP_SECTIONS.forEach(function (g) {
      var list = elements[g.list];
      if (!list) return;
      list.innerHTML = skeletonHtml() + skeletonHtml() + skeletonHtml();
      list.hidden = false;
    });
  }

  // Renders the three groups. Search and the status filter narrow all of them.
  // A group with nothing to show keeps its panel and shows an empty state, so
  // the page keeps a stable shape (an absent "Completed" panel read as a bug).
  function renderGroups() {
    var groups = groupItems(state.libraryItems);
    var total = 0;

    GROUP_SECTIONS.forEach(function (g) {
      var list = elements[g.list];
      var count = elements[g.count];
      if (!list) return;

      var items = filterItems(groups[g.key]);
      total += items.length;

      list.innerHTML = items.length ? items.map(renderCardHtml).join("") : groupEmptyHtml(g);
      list.hidden = false;
      if (count) count.textContent = String(items.length);
    });

    if (elements.libraryCountBadge) {
      elements.libraryCountBadge.textContent = total + (total === 1 ? " lesson" : " lessons");
    }

    // Cards were just replaced, so re-measure the rails and their arrows.
    wireRails();

    // An empty page and an empty result set need different words, and only the
    // former should offer "Join a class".
    if (!total) {
      if (!state.libraryItems.length) {
        setEmptyState("No Lessons Found", "Lessons your teacher posts to your section will appear here.", true);
      } else {
        setEmptyState("No Lessons Found", "No lessons match your current search or filter. Try a different keyword or clear your filters.", false);
      }
      showEmpty();
    } else {
      hideEmpty();
    }

    return total;
  }

  function stableCoverIndex(key) {
    const s = String(key || "");
    let h = 0;
    for (let i = 0; i < s.length; i += 1) {
      h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    }
    return Math.abs(h) % 4;
  }

  function escHubHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Search + status filter, applied per group so the sections stay coherent.
  // Series and quizzes carry no status, so a status filter excludes them.
  function filterItems(items) {
    const query = String((elements.librarySearchInput && elements.librarySearchInput.value) || "").trim().toLowerCase();
    const filter = String((elements.libraryFilterSelect && elements.libraryFilterSelect.value) || "all");

    return (items || []).filter(function (item) {
      const title = String(item.title || "").toLowerCase();
      if (query && title.indexOf(query) === -1) return false;
      if (filter === "all") return true;
      if (item.kind !== "lesson") return false;
      const progress = Number(item.progressPercent || 0) || 0;
      if (filter === "completed") return item.completed;
      if (filter === "in-progress") return !item.completed && progress > 0;
      if (filter === "not-started") return !item.completed && progress <= 0;
      return true;
    });
  }

  /* Names the sections feeding this page, replacing the removed feed panel's
     "Section: … • Prof: …" line. */
  function renderSectionContext(assignments) {
    const el = document.getElementById("pageSub");
    if (!el) return;
    const titles = ((assignments && assignments.classes) || []).map(function (c) {
      return String((c && c.title) || "").trim();
    }).filter(Boolean);
    el.textContent = titles.length
      ? "Lessons from " + titles.join(", ") + ", plus everything you have already started."
      : "Lessons posted to your section, plus everything you have already started.";
  }

  async function loadLibrary() {
    if (!state.user) return;

    showSkeletons();
    hideEmpty();
    if (elements.libraryCountBadge) elements.libraryCountBadge.textContent = "Loading…";

    try {
      // Progress and posted work are independent, so fetch them together. A
      // missing sections helper (or a failed assignments call) must not take
      // the whole library down — it just means no posted items to merge.
      const progressPromise = window.supabase
        .from("lesson_progress")
        .select("*")
        .eq("student_id", state.user.uid)
        .limit(30)
        .order("last_accessed_at", { ascending: false });

      const assignmentsPromise = (function () {
        if (!window.AssemblyLabSections || typeof window.AssemblyLabSections.myAssignments !== "function") {
          return Promise.resolve(null);
        }
        return window.AssemblyLabSections.myAssignments(state.user.uid)
          .then(function (data) { return data; })
          .catch(function (error) {
            console.warn("Posted-lesson lookup unavailable:", error);
            return null;
          });
      })();

      const results = await Promise.all([progressPromise, assignmentsPromise]);
      const progressResult = results[0] || {};
      const assignments = results[1];

      if (progressResult.error) {
        console.error("Error loading lesson progress:", progressResult.error);
        throw progressResult.error;
      }

      const progressRows = progressResult.data || [];

      // A lesson_progress row does not record the topic a lesson belongs to, so
      // look the tracked lessons up to learn their series. Without this a lesson
      // inside a posted topic would show as a standalone card instead of being
      // rolled up into its topic.
      const lessonSeriesMap = await loadLessonSeriesMap(progressRows);

      const built = buildLibraryItems(progressRows, assignments, lessonSeriesMap);
      state.libraryItems = built.all;

      renderSectionContext(assignments);
      renderGroups();
    } catch (error) {
      console.error("Unable to load assessment library:", error);
      clearGroups();
      setEmptyState("No Lessons Found", "Unable to load your lessons right now. Please press Refresh to try again.", false);
      showEmpty();
      if (elements.libraryCountBadge) elements.libraryCountBadge.textContent = "0 lessons";
    }
  }

  function attachEvents() {
    if (elements.refreshLibraryBtn) {
      elements.refreshLibraryBtn.addEventListener("click", function () {
        loadLibrary();
      });
    }

    if (elements.librarySearchInput) {
      elements.librarySearchInput.addEventListener("input", renderGroups);
    }

    if (elements.libraryFilterSelect) {
      elements.libraryFilterSelect.addEventListener("change", renderGroups);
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
      showHubError("User profile not found. Please contact your administrator.", "Profile unavailable");
      clearGroups();
      setEmptyState("No Lessons Found", "User profile not found. Please contact your administrator.", false);
      showEmpty();
      if (elements.libraryCountBadge) elements.libraryCountBadge.textContent = "0 lessons";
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
        showHubError("Sign-in is not available right now. Please refresh the page.", "Cannot reach sign-in");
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
        showHubError(error.message || "Unable to load your lessons right now.", "Could not load lessons");
      });
    } catch (err) {
      console.error("Lesson hub supabase init error:", err);
      showHubError("Sign-in failed. Please refresh the page and try again.", "Sign-in problem");
    }
  })();
})();