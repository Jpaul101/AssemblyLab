    (function () {
  const elements = {
    createQuizBtn: document.getElementById("createQuizBtn"),
    createSampleQuizBtn: document.getElementById("createSampleQuizBtn"),
    homeActionFeedback: document.getElementById("homeActionFeedback"),
    samplePanel: document.getElementById("samplePanel"),
    totalQuizCount: document.getElementById("totalQuizCount"),
    draftCount: document.getElementById("draftCount"),
    ongoingCount: document.getElementById("ongoingCount"),
    closedCount: document.getElementById("closedCount"),
    draftList: document.getElementById("draftList"),
    ongoingList: document.getElementById("ongoingList"),
    closedList: document.getElementById("closedList"),
    allQuizList: document.getElementById("allQuizList"),
    quizTabCountAll: document.getElementById("quizTabCountAll"),
    quizTabCountDraft: document.getElementById("quizTabCountDraft"),
    quizTabCountOngoing: document.getElementById("quizTabCountOngoing"),
    quizTabCountClosed: document.getElementById("quizTabCountClosed"),
    allQuizList: document.getElementById("allQuizList"),
    quizTabCountAll: document.getElementById("quizTabCountAll"),
    quizTabCountDraft: document.getElementById("quizTabCountDraft"),
    quizTabCountOngoing: document.getElementById("quizTabCountOngoing"),
    quizTabCountClosed: document.getElementById("quizTabCountClosed"),
    quizViewGridBtn: document.getElementById("quizViewGridBtn"),
    quizViewTableBtn: document.getElementById("quizViewTableBtn"),
    quizSelectModeBtn: document.getElementById("quizSelectModeBtn"),
    quizBulkBar: document.getElementById("quizBulkBar"),
    quizSelectAllBox: document.getElementById("quizSelectAllBox"),
    quizSelectCount: document.getElementById("quizSelectCount"),
    quizBulkDeleteBtn: document.getElementById("quizBulkDeleteBtn"),
    quizBulkCancelBtn: document.getElementById("quizBulkCancelBtn"),
    quizConfirmModal: document.getElementById("quizConfirmModal"),
    quizConfirmTitle: document.getElementById("quizConfirmTitle"),
    quizConfirmBody: document.getElementById("quizConfirmBody"),
    quizConfirmOkBtn: document.getElementById("quizConfirmOkBtn"),
    quizConfirmCancelBtn: document.getElementById("quizConfirmCancelBtn"),
    rosterModal: document.getElementById("rosterModal"),
    rosterModalTitle: document.getElementById("rosterModalTitle"),
    rosterModalCloseBtn: document.getElementById("rosterModalCloseBtn"),
    rosterRefreshBtn: document.getElementById("rosterRefreshBtn"),
    rosterBody: document.getElementById("rosterBody"),
    rosterEmpty: document.getElementById("rosterEmpty"),
    rosterFeedback: document.getElementById("rosterFeedback"),
    retakeModal: document.getElementById("retakeModal"),
    retakeModalMeta: document.getElementById("retakeModalMeta"),
    retakeModalDesc: document.getElementById("retakeModalDesc"),
    retakeNoteInput: document.getElementById("retakeNoteInput"),
    retakeModalFeedback: document.getElementById("retakeModalFeedback"),
    retakeModalCloseBtn: document.getElementById("retakeModalCloseBtn"),
    retakeModalCancelBtn: document.getElementById("retakeModalCancelBtn"),
    retakeModalConfirmBtn: document.getElementById("retakeModalConfirmBtn")
  };

  const state = {
    user: null,
    quizzes: [],
    assignments: [],
    rosterQuizId: "",
    rosterToken: 0,
    retakeTarget: null,
    quizView: null,
    quizSelecting: false,
    quizSelected: new Set(),
    quizConfirmResolve: null
  };

  state.sampleReady = null;

  function injectSkeleton() {
    const boxes = [elements.draftList, elements.ongoingList, elements.closedList, elements.allQuizList].filter(Boolean);
    boxes.forEach(box => {
      if (!box.innerHTML.trim() || box.querySelector('.empty-illustration')) {
        box.innerHTML = '<div class="skel-row" style="display:flex;align-items:center;gap:11px;padding:11px 0;"><span class="skel skel-ic" style="width:32px;height:32px;flex:0 0 32px;border-radius:8px;display:block;" aria-hidden="true"></span><span class="skel skel-ln" style="height:12px;flex:1;display:block;" aria-hidden="true"></span></div>'.repeat(2);
      }
    });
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
    var ms = getTimeMs(value);
    if (ms == null) {
      return "No date";
    }

    var date = new Date(ms);
    if (isNaN(date.getTime())) {
      return "No date";
    }

    return date.toLocaleString([], {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  // Cover artwork hashed from the id (not the row index) so re-sorting
  // never reshuffles artwork — same system as the student library.
  function coverClass(id) {
    var hs = String(id == null ? "" : id);
    var hid = 0;
    for (var hi = 0; hi < hs.length; hi++) { hid = ((hid << 5) - hid + hs.charCodeAt(hi)) | 0; }
    return "cover-" + (Math.abs(hid) % 4);
  }

  function qsLabel(n) {
    n = Number(n || 0);
    return n === 1 ? "1 Q" : n + " Qs";
  }

  function setActionFeedback(message, tone) {
    if (!elements.homeActionFeedback) return;

    elements.homeActionFeedback.textContent = message || "";
    if (message) {
      elements.homeActionFeedback.classList.add("is-visible");
    } else {
      elements.homeActionFeedback.classList.remove("is-visible");
    }
    elements.homeActionFeedback.style.color = tone === "error" ? "#b91c1c" : "#166534";
  }

  function getTimeMs(value) {
    if (value == null) return null;

    if (typeof value === "number") return isFinite(value) ? value : null;

    if (typeof value === "string") {
      var parsed = new Date(value);
      return isFinite(parsed.getTime()) ? parsed.getTime() : null;
    }

    if (value instanceof Date) return isFinite(value.getTime()) ? value.getTime() : null;

    return null;
  }

  function renderCards(container, items, emptyText) {
    if (!container) return;

    if (!items.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<i class='fa-regular fa-folder-open' aria-hidden='true'></i>"
        + "<p class='status-note'>" + escapeHtml(emptyText) + "</p>"
        + "</div>";
      return;
    }

    container.innerHTML = items.map(function (item, i) {
      var dueText = item.dueAt ? ("Due: " + formatDate(item.dueAt)) : "No due date";
      var statusText = item.status || "draft";
      var joinCodes = Array.isArray(item.joinCodes) ? item.joinCodes : [];
      var joinCodeText = joinCodes.length ? ("Join code: " + joinCodes[0]) : "No join code yet";
      var checked = state.quizSelected.has(String(item.id)) ? " checked" : "";
      return ""
        + "<article class='quiz-card t-quiz-card' data-id='" + escapeHtml(item.id) + "' style='--d:" + Math.min(i * 50, 320) + "ms'>"
        + "<span class='c-check select-box'><input type='checkbox' data-select-quiz='" + escapeHtml(item.id) + "' aria-label='Select " + escapeHtml(item.title || "Untitled Quiz") + "'" + checked + "></span>"
        + "<div class='quiz-cover " + coverClass(item.id) + "' aria-hidden='true'><i class='fa-solid fa-clipboard-list'></i><span class='cover-qs'>" + qsLabel(item.questionCount) + "</span></div>"
        + "<div class='quiz-body'>"
        + "<h3>" + escapeHtml(item.title || "Untitled Quiz") + "</h3>"
        + "<p class='quiz-meta'>" + escapeHtml(item.type || "General") + " \u2022 " + Number(item.questionCount || 0) + " questions</p>"
        + "<p class='quiz-meta'>Status: " + escapeHtml(statusText) + " \u2022 " + escapeHtml(dueText) + "</p>"
        + "<p class='quiz-meta'>" + escapeHtml(joinCodeText) + "</p>"
        + "<div class='quiz-actions'>"
        + "<button class='ghost-btn quiz-edit-btn' data-id='" + escapeHtml(item.id) + "'>Edit</button>"
        + (joinCodes.length ? "<button class='ghost-btn quiz-copy-code-btn' data-code='" + escapeHtml(joinCodes[0]) + "'>Copy Code</button>" : "")
        + "<button class='ghost-btn quiz-roster-btn' data-id='" + escapeHtml(item.id) + "' data-title='" + escapeHtml(item.title || "Untitled Quiz") + "'><i class='fa-solid fa-satellite-dish' aria-hidden='true'></i>Class List</button>"
        + "</div>"
        + "</div>"
        + "</article>";
    }).join("");

    bindQuizCardButtons(container);
    container.querySelectorAll(".quiz-roster-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        openRosterModal(button.getAttribute("data-id") || "", button.getAttribute("data-title") || "Quiz");
      });
    });

    container.querySelectorAll(".quiz-copy-code-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        var code = String(button.getAttribute("data-code") || "").trim();
        if (!code) return;
        navigator.clipboard.writeText(code).then(function () {
          setActionFeedback("Join code copied: " + code, "ok");
        }).catch(function () {
          setActionFeedback("Unable to copy code automatically. Code: " + code, "error");
        });
      });
    });
  }

  // ── Grid / Table views + Select mode (mirrors Lesson Library) ──
  function currentQuizView() {
    if (state.quizView) return state.quizView;
    try {
      state.quizView = localStorage.getItem("al_quiz_view") === "table" ? "table" : "grid";
    } catch (e) { state.quizView = "grid"; }
    return state.quizView;
  }
  function setQuizView(view) {
    state.quizView = view === "table" ? "table" : "grid";
    try { localStorage.setItem("al_quiz_view", state.quizView); } catch (e) {}
    syncQuizViewChrome();
    renderHome();
  }
  function syncQuizViewChrome() {
    var view = currentQuizView();
    [["quizViewGridBtn", "grid"], ["quizViewTableBtn", "table"]].forEach(function (pair) {
      var btn = elements[pair[0]];
      if (!btn) return;
      var on = view === pair[1];
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function quizTableHeadHTML() {
    return "<div class='quiz-table-head' role='row' aria-hidden='true'><span class='c-check'></span><span>Quiz Title</span><span>Questions</span><span>Due</span><span></span></div>";
  }
  function renderTable(container, items, emptyText) {
    if (!container) return;
    if (!items.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<i class='fa-regular fa-folder-open' aria-hidden='true'></i>"
        + "<p class='status-note'>" + escapeHtml(emptyText) + "</p>"
        + "</div>";
      return;
    }
    container.innerHTML = "<div class='quiz-table' role='table'>" + quizTableHeadHTML() + items.map(function (item) {
      var dueText = item.dueAt ? formatDate(item.dueAt) : "No due date";
      var checked = state.quizSelected.has(String(item.id)) ? " checked" : "";
      return "<div class='quiz-table-row' role='row' data-id='" + escapeHtml(item.id) + "'>"
        + "<span class='c-check select-box' role='cell'><input type='checkbox' data-select-quiz='" + escapeHtml(item.id) + "' aria-label='Select " + escapeHtml(item.title || "Untitled Quiz") + "'" + checked + "></span>"
        + "<span class='c-title' role='cell'><span>" + escapeHtml(item.title || "Untitled Quiz") + "</span></span>"
        + "<span class='c-meta' role='cell'>" + Number(item.questionCount || 0) + " questions</span>"
        + "<span class='c-meta' role='cell'>" + escapeHtml(dueText) + "</span>"
        + "<span class='c-actions' role='cell'><button type='button' class='ghost-btn quiz-edit-btn' data-id='" + escapeHtml(item.id) + "'>Edit</button></span>"
        + "</div>";
    }).join("") + "</div>";
    bindQuizCardButtons(container);
  }
  function visibleQuizBoxes() {
    var active = document.querySelector('.quiz-tab-panel.is-active') || document;
    return Array.prototype.slice.call(active.querySelectorAll('input[data-select-quiz]'));
  }
  function updateQuizBulkUI() {
    var n = state.quizSelected.size;
    if (elements.quizSelectCount) elements.quizSelectCount.textContent = n + " selected";
    if (elements.quizBulkDeleteBtn) {
      elements.quizBulkDeleteBtn.disabled = n === 0;
      elements.quizBulkDeleteBtn.style.opacity = n === 0 ? "0.55" : "";
    }
    if (elements.quizSelectAllBox) {
      var boxes = visibleQuizBoxes();
      var checked = boxes.filter(function (b) { return b.checked; }).length;
      elements.quizSelectAllBox.checked = boxes.length > 0 && checked === boxes.length;
      elements.quizSelectAllBox.indeterminate = checked > 0 && checked < boxes.length;
    }
  }
  function setQuizSelectMode(on) {
    state.quizSelecting = !!on;
    ["allQuizList", "draftList", "ongoingList", "closedList"].forEach(function (id) {
      var box = elements[id];
      if (box) box.classList.toggle("is-selecting", state.quizSelecting);
    });
    if (elements.quizBulkBar) elements.quizBulkBar.classList.toggle("hidden", !state.quizSelecting);
    if (elements.quizSelectModeBtn) elements.quizSelectModeBtn.setAttribute("aria-pressed", state.quizSelecting ? "true" : "false");
    if (!state.quizSelecting) {
      state.quizSelected.clear();
      document.querySelectorAll('input[data-select-quiz]').forEach(function (b) { b.checked = false; });
      if (elements.quizSelectAllBox) { elements.quizSelectAllBox.checked = false; elements.quizSelectAllBox.indeterminate = false; }
    }
    updateQuizBulkUI();
  }
  function quizConfirmDialog(opts) {
    return new Promise(function (resolve) {
      if (!elements.quizConfirmModal) { resolve(window.confirm(opts.body || opts.title || "Are you sure?")); return; }
      if (elements.quizConfirmTitle) elements.quizConfirmTitle.textContent = opts.title || "Are you sure?";
      if (elements.quizConfirmBody) elements.quizConfirmBody.textContent = opts.body || "";
      if (elements.quizConfirmOkBtn) elements.quizConfirmOkBtn.textContent = opts.confirmText || "Confirm";
      state.quizConfirmResolve = resolve;
      elements.quizConfirmModal.classList.remove("hidden");
      if (elements.quizConfirmCancelBtn) elements.quizConfirmCancelBtn.focus();
    });
  }
  function closeQuizConfirm(result) {
    if (elements.quizConfirmModal) elements.quizConfirmModal.classList.add("hidden");
    if (state.quizConfirmResolve) { state.quizConfirmResolve(result); state.quizConfirmResolve = null; }
  }
  async function quizBulkDelete() {
    if (!state.quizSelected.size) return;
    var ids = Array.prototype.slice.call(state.quizSelected);
    var go = await quizConfirmDialog({
      title: "Permanently delete " + ids.length + " selected quiz" + (ids.length === 1 ? "" : "zes") + "?",
      body: "This cannot be undone. Quizzes with student records may fail to delete.",
      confirmText: "Delete"
    });
    if (!go) return;
    setActionFeedback("Deleting...", "ok");
    var gone = 0, kept = [];
    for (var i = 0; i < ids.length; i++) {
      try {
        var res = await window.supabase.from("quizzes").delete().eq("id", ids[i]);
        if (res.error) throw res.error;
        gone++;
      } catch (e) { kept.push(ids[i]); }
    }
    setActionFeedback(
      kept.length ? ("Deleted " + gone + ", kept " + kept.length + " (likely has student records).") : ("Deleted " + gone + " quiz" + (gone === 1 ? "" : "zes") + "."),
      kept.length ? "error" : "success"
    );
    setQuizSelectMode(false);
    await loadQuizzes();
    renderHome();
  }
  function bindQuizSelectChrome() {
    if (window.__quizSelectChromeBound) return;
    window.__quizSelectChromeBound = true;
    if (elements.quizViewGridBtn) elements.quizViewGridBtn.addEventListener("click", function () { setQuizView("grid"); });
    if (elements.quizViewTableBtn) elements.quizViewTableBtn.addEventListener("click", function () { setQuizView("table"); });
    if (elements.quizSelectModeBtn) elements.quizSelectModeBtn.addEventListener("click", function () { setQuizSelectMode(!state.quizSelecting); });
    if (elements.quizBulkCancelBtn) elements.quizBulkCancelBtn.addEventListener("click", function () { setQuizSelectMode(false); });
    if (elements.quizSelectAllBox) elements.quizSelectAllBox.addEventListener("change", function () {
      visibleQuizBoxes().forEach(function (b) {
        b.checked = elements.quizSelectAllBox.checked;
        if (b.checked) state.quizSelected.add(String(b.getAttribute("data-select-quiz") || ""));
        else state.quizSelected.delete(String(b.getAttribute("data-select-quiz") || ""));
      });
      updateQuizBulkUI();
    });
    if (elements.quizBulkDeleteBtn) elements.quizBulkDeleteBtn.addEventListener("click", quizBulkDelete);
    if (elements.quizConfirmCancelBtn) elements.quizConfirmCancelBtn.addEventListener("click", function () { closeQuizConfirm(false); });
    if (elements.quizConfirmModal) elements.quizConfirmModal.addEventListener("click", function (e) {
      if (e.target === elements.quizConfirmModal) closeQuizConfirm(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && elements.quizConfirmModal && !elements.quizConfirmModal.classList.contains("hidden")) closeQuizConfirm(false);
    });
    if (elements.quizConfirmOkBtn) elements.quizConfirmOkBtn.addEventListener("click", function () { closeQuizConfirm(true); });
  }
  function bindQuizCardButtons(container) {
    if (!container) return;
    container.querySelectorAll(".quiz-edit-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        var quizId = button.getAttribute("data-id") || "";
        window.location.href = "teacherQuiz-create.html?quizId=" + encodeURIComponent(quizId);
      });
    });
    container.querySelectorAll('input[data-select-quiz]').forEach(function (box) {
      box.addEventListener("change", function () {
        var id = String(box.getAttribute("data-select-quiz") || "");
        if (box.checked) state.quizSelected.add(id);
        else state.quizSelected.delete(id);
        updateQuizBulkUI();
      });
    });
  }

  // ── Live sessions roster + retake grants ───────────────────────────
  function rosterSetFeedback(message, tone) {
    if (!elements.rosterFeedback) return;
    elements.rosterFeedback.textContent = message || "";
    elements.rosterFeedback.style.color = tone === "error" ? "#b91c1c" : "#166534";
  }

  function rosterFmtDuration(ms) {
    if (ms == null || !isFinite(ms) || ms < 0) return "—";
    var totalSec = Math.floor(ms / 1000);
    if (totalSec < 60) return totalSec + "s";
    var mins = Math.floor(totalSec / 60);
    if (mins < 60) return mins + "m";
    return Math.floor(mins / 60) + "h " + (mins % 60) + "m";
  }

  function rosterStatusFor(row, durationMs, nowMs) {
    var st = String(row.status || "").toLowerCase();
    if (st === "submitted") return { key: "completed", label: "Completed" };
    if (st === "pending_review") return { key: "review", label: "Pending review" };
    if (st === "auto_submitted") return { key: "timeout", label: "Timed out" };
    if (st === "in_progress") {
      if (row.startedMs && durationMs > 0 && nowMs - row.startedMs >= durationMs) {
        return { key: "timeout", label: "Unfinished (timed out)" };
      }
      return { key: "progress", label: "In progress" };
    }
    if (row.finishedMs) return { key: "completed", label: "Completed" };
    return { key: "review", label: "Submitted" };
  }

  function rosterScoreLabel(row) {
    if (typeof row.percent === "number" && row.percent != null) return row.percent + "%";
    var auto = Number(row.autoGradablePoints || 0);
    if (auto > 0) return Number(row.earnedPoints || 0) + "/" + auto;
    return "—";
  }

  function openRosterModal(quizId, title) {
    if (!quizId) return;
    state.rosterQuizId = quizId;
    if (elements.rosterModalTitle) {
      elements.rosterModalTitle.textContent = "Live Session: " + (title || "Quiz");
    }
    if (elements.rosterModal) elements.rosterModal.classList.add("show");
    loadRoster();
  }

  function closeRosterModal() {
    if (elements.rosterModal) elements.rosterModal.classList.remove("show");
  }

  async function loadRoster() {
    if (!elements.rosterBody) return;
    var quizId = state.rosterQuizId || "";
    state.rosterQuizId = quizId;
    if (!quizId) {
      elements.rosterBody.innerHTML = "";
      if (elements.rosterEmpty) elements.rosterEmpty.classList.remove("hidden");
      return;
    }
    var token = ++state.rosterToken;
    rosterSetFeedback("Loading class list…", "");
    try {
      var quiz = (state.quizzes || []).filter(function (q) { return String(q.id) === String(quizId); })[0] || {};
      var durationMs = Math.max(60000, Math.floor((Number(quiz.durationMinutes) || 60) * 60000));

      var camel = await window.supabase.from("quiz_attempts").select("*").eq("quizId", quizId).limit(200);
      var snake = await window.supabase.from("quiz_attempts").select("*").eq("quiz_id", quizId).limit(200);
      if (camel.error) throw camel.error;
      if (snake.error) throw snake.error;
      var seen = {};
      var rows = (camel.data || []).concat(snake.data || []).filter(function (row) {
        if (!row || !row.id || seen[row.id]) return false;
        seen[row.id] = true;
        return true;
      }).map(function (row) {
        var started = getTimeMs(row.started_at != null ? row.started_at : row.startedAt);
        var finished = getTimeMs(row.finished_at != null ? row.finished_at : row.submittedAt);
        var uid = String(row.user_id != null ? row.user_id : (row.userId || row.userEmail || ""));
        return {
          attemptId: String(row.id || ""),
          userKey: uid,
          studentName: String(row.studentName || row.userEmail || "Unknown student"),
          status: String(row.status || "").trim().toLowerCase(),
          startedMs: started != null ? started : 0,
          finishedMs: finished != null ? finished : 0,
          durationSeconds: Number(row.durationSeconds || 0) || 0,
          earnedPoints: row.earnedPoints,
          autoGradablePoints: row.autoGradablePoints,
          percent: (typeof row.percent === "number") ? row.percent : null
        };
      });

      var grantsByUser = {};
      try {
        var gres = await window.supabase.from("quiz_retakes").select("*").eq("quiz_id", quizId).limit(200);
        if (gres.error) throw gres.error;
        (gres.data || []).forEach(function (g) {
          var key = String(g.user_id || "");
          if (!key) return;
          var t = new Date(g.granted_at).getTime();
          if (isNaN(t)) return;
          if (!grantsByUser[key]) grantsByUser[key] = [];
          grantsByUser[key].push({ at: t, by: String(g.granted_by_email || ""), note: String(g.note || "") });
        });
      } catch (grantError) {
        console.warn("Retake grants unavailable (apply migration 019):", grantError);
      }

      if (token !== state.rosterToken) return; // stale selection changed mid-flight
      renderRoster(rows, grantsByUser, durationMs);
      rosterSetFeedback("", "");
    } catch (error) {
      console.error("Unable to load roster:", error);
      if (token !== state.rosterToken) return;
      elements.rosterBody.innerHTML = "";
      if (elements.rosterEmpty) elements.rosterEmpty.classList.remove("hidden");
      rosterSetFeedback("Unable to load class list right now.", "error");
    }
  }

  function renderRoster(rows, grantsByUser, durationMs) {
    if (!elements.rosterBody) return;
    var nowMs = Date.now();
    var byUser = {};
    rows.forEach(function (row) {
      var key = row.userKey || row.attemptId;
      if (!byUser[key] || (row.startedMs || 0) > (byUser[key].startedMs || 0)) {
        byUser[key] = row;
      }
    });
    var latest = Object.keys(byUser).map(function (key) { return byUser[key]; });
    latest.sort(function (a, b) { return (b.startedMs || 0) - (a.startedMs || 0); });

    if (elements.rosterEmpty) {
      elements.rosterEmpty.classList.toggle("hidden", latest.length > 0);
    }
    if (!latest.length) {
      elements.rosterBody.innerHTML = "";
      return;
    }

    elements.rosterBody.innerHTML = latest.map(function (row) {
      var info = rosterStatusFor(row, durationMs, nowMs);
      var spentMs = row.finishedMs && row.startedMs
        ? (row.finishedMs - row.startedMs)
        : (row.durationSeconds > 0 ? row.durationSeconds * 1000 : (row.startedMs ? nowMs - row.startedMs : null));
      var spent = rosterFmtDuration(spentMs) + (info.key === "progress" ? " (ongoing)" : "");
      var grants = grantsByUser[row.userKey] || [];
      var freshGrant = grants.some(function (g) { return g.at > (row.startedMs || 0); });
      var blocked = (info.key === "timeout") && !freshGrant;
      return ""
        + "<tr>"
        + "<td>" + escapeHtml(row.studentName) + "</td>"
        + "<td>" + escapeHtml(rosterScoreLabel(row)) + "</td>"
        + "<td><span class='roster-status " + escapeHtml(info.key) + "'>" + escapeHtml(info.label) + "</span></td>"
        + "<td>" + escapeHtml(spent) + "</td>"
        + "<td>" + grants.length + (blocked ? " (needs new)" : "") + "</td>"
        + "<td><button class='ghost-btn retake-btn' type='button' data-uid='" + escapeHtml(row.userKey) + "' data-name='" + escapeHtml(row.studentName) + "'>Grant Retake</button></td>"
        + "</tr>";
    }).join("");
  }

  function closeRetakeModal() {
    state.retakeTarget = null;
    if (elements.retakeModal) elements.retakeModal.classList.remove("show");
    if (elements.retakeModalFeedback) elements.retakeModalFeedback.textContent = "";
  }

  function openRetakeModal(uid, name) {
    if (!elements.retakeModal) return;
    state.retakeTarget = { uid: uid, name: name };
    var quiz = (state.quizzes || []).filter(function (q) { return String(q.id) === String(state.rosterQuizId); })[0] || {};
    if (elements.retakeModalMeta) {
      elements.retakeModalMeta.textContent = name + " • " + (quiz.title || "Quiz");
    }
    if (elements.retakeModalDesc) {
      elements.retakeModalDesc.textContent = "This grants " + name + " one more run, effective immediately. It only unlocks a new start if their latest attempt timed out.";
    }
    if (elements.retakeNoteInput) elements.retakeNoteInput.value = "";
    if (elements.retakeModalFeedback) elements.retakeModalFeedback.textContent = "";
    if (elements.retakeModalConfirmBtn) {
      elements.retakeModalConfirmBtn.disabled = false;
      elements.retakeModalConfirmBtn.innerHTML = "<i class='fa-solid fa-rotate-right' aria-hidden='true'></i> Grant Retake";
    }
    elements.retakeModal.classList.add("show");
  }

  async function confirmRetake() {
    if (!state.retakeTarget || !state.rosterQuizId) return;
    var feedback = elements.retakeModalFeedback;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(state.retakeTarget.uid || ""))) {
      if (feedback) {
        feedback.textContent = "Cannot grant a retake: this row has no linked student account.";
        feedback.style.color = "#b91c1c";
      }
      return;
    }
    var confirmBtn = elements.retakeModalConfirmBtn;
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = "Granting…";
    }
    if (feedback) {
      feedback.textContent = "Granting retake…";
      feedback.style.color = "#0f766e";
    }
    try {
      var payload = {
        quiz_id: state.rosterQuizId,
        user_id: state.retakeTarget.uid,
        granted_by: state.user.uid,
        granted_by_email: state.user.email || "",
        note: elements.retakeNoteInput ? String(elements.retakeNoteInput.value || "").slice(0, 140) : ""
      };
      var res = await window.supabase.from("quiz_retakes").insert(payload);
      if (res.error) throw res.error;
      closeRetakeModal();
      await loadRoster();
      rosterSetFeedback("Retake granted to " + state.retakeTarget.name + ".", "");
      state.retakeTarget = null;
    } catch (error) {
      console.error("Unable to grant retake:", error);
      var msg = String((error && (error.message || error.code)) || "");
      if (feedback) {
        feedback.textContent = (/42P01|does not exist|relation|schema cache/i.test(msg))
          ? "Retake table not found. Ask an admin to apply migration 019_quiz_live_sessions.sql, then try again."
          : "Unable to grant retake right now.";
        feedback.style.color = "#b91c1c";
      }
    } finally {
      if (elements.retakeModalConfirmBtn) {
        elements.retakeModalConfirmBtn.disabled = false;
        elements.retakeModalConfirmBtn.innerHTML = "<i class='fa-solid fa-rotate-right' aria-hidden='true'></i> Grant Retake";
      }
    }
  }

  function mergeAssignmentData() {
    var nowMs = Date.now();
    var draft = [];
    var ongoing = [];
    var closed = [];

    var assignmentByQuiz = {};
    state.assignments.forEach(function (item) {
      if (!assignmentByQuiz[item.quizId]) {
        assignmentByQuiz[item.quizId] = [];
      }
      assignmentByQuiz[item.quizId].push(item);
    });

    var all = state.quizzes.map(function (quiz) {
      var linked = assignmentByQuiz[quiz.id] || [];
      var nearestAssignmentDue = linked
        .map(function (entry) { return getTimeMs(entry.dueAt); })
        .filter(function (v) { return v != null; })
        .sort(function (a, b) { return a - b; })[0] || null;

      var dueCandidates = [];
      if (nearestAssignmentDue != null) dueCandidates.push(nearestAssignmentDue);
      if (quiz.dueAtMs != null) dueCandidates.push(quiz.dueAtMs);

      var nearestDue = dueCandidates.length ? Math.min.apply(null, dueCandidates) : null;
      var dueAt = nearestDue != null ? nearestDue : null;
      var assignmentCodes = linked.map(function (entry) {
        return String(entry.joinCode || "").trim().toUpperCase();
      }).filter(Boolean);
      var joinCodes = Array.from(new Set(assignmentCodes.concat(quiz.shareCode ? [quiz.shareCode] : [])));

      var base = {
        id: quiz.id,
        title: quiz.title,
        type: quiz.type,
        questionCount: quiz.questionCount,
        status: quiz.status,
        dueAt: dueAt,
        joinCodes: joinCodes
      };

      if (quiz.status === "draft") {
        draft.push(base);
      } else if (nearestDue != null && nearestDue <= nowMs) {
        closed.push(base);
      } else if (quiz.status === "published") {
        ongoing.push(base);
      }

      return base;
    });

    return {
      draft: draft,
      ongoing: ongoing,
      closed: closed,
      all: all
    };
  }

  async function loadAssignments() {
    state.assignments = [];
  }

  async function loadQuizzes() {
    var { data: quizzes, error } = await window.supabase
      .from("quizzes")
      .select("*")
      .eq("createdBy", state.user.uid)
      .order("createdAt", { ascending: false })
      .limit(60);

    if (error) {
      console.error("Error loading quizzes:", error);
      state.quizzes = [];
      renderHome();
      return;
    }

    state.quizzes = (quizzes || []).map(function (data) {
      return {
        id: data.id,
        title: data.title || "Untitled Quiz",
        type: data.type || "General",
        status: data.status || "draft",
        durationMinutes: Math.max(1, Number(data.durationMinutes || data.duration_minutes || 60) || 60),
        questionCount: Array.isArray(data.questions) ? data.questions.length : 0,
        shareCode: String(data.share_code || data.shareCode || "").trim().toUpperCase(),
        dueAtMs: getTimeMs(data.dueAt || data.publishDueAt || data.deadline || null),
        createdAt: data.createdAt || null
      };
    });
  }

  function renderQuizList(container, items, emptyText) {
    if (currentQuizView() === "table") renderTable(container, items, emptyText);
    else renderCards(container, items, emptyText);
    if (container) container.classList.toggle("is-selecting", state.quizSelecting);
  }

  function renderHome() {
    var groups = mergeAssignmentData();

    if (elements.totalQuizCount) elements.totalQuizCount.textContent = String(groups.all.length);
    if (elements.draftCount) elements.draftCount.textContent = String(groups.draft.length);
    if (elements.ongoingCount) elements.ongoingCount.textContent = String(groups.ongoing.length);
    if (elements.closedCount) elements.closedCount.textContent = String(groups.closed.length);
    if (elements.quizTabCountAll) elements.quizTabCountAll.textContent = String(groups.all.length);
    if (elements.quizTabCountDraft) elements.quizTabCountDraft.textContent = String(groups.draft.length);
    if (elements.quizTabCountOngoing) elements.quizTabCountOngoing.textContent = String(groups.ongoing.length);
    if (elements.quizTabCountClosed) elements.quizTabCountClosed.textContent = String(groups.closed.length);

    syncQuizViewChrome();
    renderQuizList(elements.draftList, groups.draft, "No draft quizzes yet.");
    renderQuizList(elements.ongoingList, groups.ongoing, "No ongoing published quizzes.");
    renderQuizList(elements.closedList, groups.closed, "No deadline-completed quizzes yet.");
    renderQuizList(elements.allQuizList, groups.all, "No quizzes created yet.");
    updateQuizBulkUI();
  }

  function attachEvents() {
    if (elements.createQuizBtn) {
      elements.createQuizBtn.addEventListener("click", function () {
        window.location.href = "teacherQuiz-create.html";
      });
    }

    if (elements.rosterModalCloseBtn) {
      elements.rosterModalCloseBtn.addEventListener("click", closeRosterModal);
    }
    if (elements.rosterModal) {
      elements.rosterModal.addEventListener("click", function (event) {
        if (event.target === elements.rosterModal) {
          closeRosterModal();
        }
      });
    }
    if (elements.rosterRefreshBtn) {
      elements.rosterRefreshBtn.addEventListener("click", function () { loadRoster(); });
    }
    if (elements.rosterBody) {
      elements.rosterBody.addEventListener("click", function (event) {
        var button = event.target.closest ? event.target.closest(".retake-btn") : null;
        if (!button) return;
        openRetakeModal(button.getAttribute("data-uid") || "", button.getAttribute("data-name") || "Student");
      });
    }
    if (elements.retakeModalCloseBtn) {
      elements.retakeModalCloseBtn.addEventListener("click", closeRetakeModal);
    }
    if (elements.retakeModalCancelBtn) {
      elements.retakeModalCancelBtn.addEventListener("click", closeRetakeModal);
    }
    if (elements.retakeModal) {
      elements.retakeModal.addEventListener("click", function (event) {
        if (event.target === elements.retakeModal) {
          closeRetakeModal();
        }
      });
    }
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      if (elements.retakeModal && elements.retakeModal.classList.contains("show")) {
        closeRetakeModal();
      } else if (elements.rosterModal && elements.rosterModal.classList.contains("show")) {
        closeRosterModal();
      }
    });
    if (elements.retakeModalConfirmBtn) {
      elements.retakeModalConfirmBtn.addEventListener("click", confirmRetake);
    }
  }

  function showPublishRedirectNotice() {
    var notice = "";
    try {
      notice = String(sessionStorage.getItem("teacherQuizPublishNotice") || "").trim();
      if (notice) sessionStorage.removeItem("teacherQuizPublishNotice");
      if (!notice) {
        notice = String(sessionStorage.getItem("teacherQuizDraftNotice") || "").trim();
        if (notice) sessionStorage.removeItem("teacherQuizDraftNotice");
      }
    } catch (e) {
      notice = "";
    }
    if (notice) {
      setActionFeedback(notice, "ok");
      setTimeout(function () { setActionFeedback("", "ok"); }, 6000);
    }
  }

  async function initializeForProfessor(user) {
    state.user = user;

    var { data: userData, error: userError } = await window.supabase
      .from("user_profiles")
      .select("*")
      .eq("id", state.user.uid)
      .single();

    if (userError || !userData) {
      throw new Error("User profile not found.");
    }

    var role = String(userData.role || "student").toLowerCase();
if (role !== "teacher" && role !== "professor") {
      window.location.href = role === "student" ? "student-dashboard.html" : "/";
      return;
    }

    attachEvents();
    bindQuizSelectChrome();
    showPublishRedirectNotice();
    // Skeleton-first: never paint cached cards (stale data flashed as real
    // content on refresh). Skeletons show until the fresh fetch renders.
    injectSkeleton();
    // parallel fetch (was serial)
    await Promise.all([loadQuizzes(), loadAssignments()]);
    renderHome();
  }

  (async function initializeWithSupabase() {
    try {
      var supabaseClient = window.supabase;
      if (!supabaseClient) {
        console.error("Teacher quiz home: supabase client not found");
        if (elements.allQuizList) {
          elements.allQuizList.innerHTML = "<div class='empty-illustration'><i class='fa-regular fa-folder-open'></i><p class='status-note'>Authentication not available.</p></div>";
        }
        return;
      }

      var { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();

      if (sessionError || !session || !session.user) {
        window.location.href = "login.html";
        return;
      }

      var user = {
        uid: session.user.id,
        email: session.user.email || "",
        displayName: session.user.user_metadata?.full_name || session.user.user_metadata?.name || ""
      };

      initializeForProfessor(user).catch(function (error) {
        console.error("Teacher quiz home initialize error:", error);
      });
    } catch (err) {
      console.error("Teacher quiz home supabase init error:", err);
    }
  })();
})();
