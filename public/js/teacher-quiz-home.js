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
    endedList: document.getElementById("endedList"),
    archiveList: document.getElementById("archiveList"),
    quizTabCountDraft: document.getElementById("quizTabCountDraft"),
    quizTabCountOngoing: document.getElementById("quizTabCountOngoing"),
    quizTabCountEnded: document.getElementById("quizTabCountEnded"),
    quizTabCountArchive: document.getElementById("quizTabCountArchive"),
    quizViewGridBtn: document.getElementById("quizViewGridBtn"),
    quizViewTableBtn: document.getElementById("quizViewTableBtn"),
    quizSelectModeBtn: document.getElementById("quizSelectModeBtn"),
    quizBulkBar: document.getElementById("quizBulkBar"),
    quizSelectAllBox: document.getElementById("quizSelectAllBox"),
    quizSelectCount: document.getElementById("quizSelectCount"),
    quizBulkArchiveBtn: document.getElementById("quizBulkArchiveBtn"),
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
  // Quiz whose detail drawer is open (null when closed).
  drawerQuizId: null,
    // Sections the open quiz is posted to, and the active submissions filter.
    drawerSections: [],
    drawerSectionId: "",
    drawerSubsToken: 0,
    retakeTarget: null,
    quizView: null,
    quizSelecting: false,
    quizSelected: new Set(),
    quizConfirmResolve: null
  };

  state.sampleReady = null;

  function openQuizPreview(id) {
    var quizId = String(id || "").trim();
    if (!quizId) return;
    window.open("quiz-take.html?quiz=" + encodeURIComponent(quizId) + "&preview=teacher", "_blank", "noopener");
  }

  function injectSkeleton() {
    const boxes = [elements.ongoingList, elements.endedList, elements.draftList, elements.archiveList].filter(Boolean);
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
  // never reshuffles artwork .  same system as the student library.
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
    // Tone via classes (not inline color) so dark-mode CSS can apply.
    elements.homeActionFeedback.style.color = "";
    elements.homeActionFeedback.classList.toggle("is-err", tone === "error" && !!message);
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
      // Mirror Lesson empty: large dashed illustration with CTA for draft/ongoing, simple for others
      var isOngoing = container.id === "ongoingList";
      var isDraft = container.id === "draftList";
      var isArchive = container.id === "archiveList";
      var title = emptyText || "No quizzes yet.";
      // use lesson-like empty with icon + title + CTA for primary tabs
      var cta = (isOngoing || isDraft) ? "<button class='empty-cta' data-create-quiz><i class='fa-solid fa-plus' aria-hidden='true'></i> Create Your First Quiz</button>" : "";
      var desc = isDraft ? "Drafts are only visible to you until you publish."
        : isArchive ? "Archived quizzes are hidden from students."
        : isOngoing ? "Published quizzes without a passed deadline appear here."
        : "Quizzes whose deadline has passed appear here.";
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<i class='fa-regular fa-folder-open' aria-hidden='true'></i>"
        + "<h4>" + escapeHtml(title) + "</h4>"
        + "<p>" + escapeHtml(desc) + "</p>"
        + cta
        + "</div>";
      var btn = container.querySelector("[data-create-quiz]");
      if (btn) btn.addEventListener("click", function () { window.location.href = "teacherQuiz-create.html"; });
      return;
    }

    var cardsHtml = items.map(function (item, i) {
      var dueText = item.dueAt ? formatDate(item.dueAt) : "";
      var checked = state.quizSelected.has(String(item.id)) ? " checked" : "";
      var metaParts = [];
      metaParts.push(Number(item.questionCount || 0) + " Questions");
      if (dueText) metaParts.push(escapeHtml(dueText));
      var meta = metaParts.join(" \u2022 ");
      var sectionChips = (item.sections || []).map(function (s) {
        return "<span class='assign-tag'>" + escapeHtml(s) + "</span>";
      }).join("");
      var cover = coverClass(item.id);
      return ""
        + "<article class='quiz-card t-quiz-card " + cover + "' data-id='" + escapeHtml(item.id) + "' tabindex='0' role='button' aria-label='Open " + escapeHtml(item.title || "Untitled Quiz") + "' style='--d:" + Math.min(i * 50, 320) + "ms'>"
        + "<span class='c-check select-box'><input type='checkbox' data-select-quiz='" + escapeHtml(item.id) + "' aria-label='Select " + escapeHtml(item.title || "Untitled Quiz") + "'" + checked + "></span>"
        + "<div class='quiz-cover " + cover + "' aria-hidden='true'><i class='fa-solid fa-clipboard-list' aria-hidden='true'></i><span class='cover-qs'>" + qsLabel(item.questionCount) + "</span></div>"
        + "<div class='quiz-body'>"
        + "<h3>" + escapeHtml(item.title || "Untitled Quiz") + "</h3>"
        + "<p class='quiz-author'>" + meta + "</p>"
        + (sectionChips ? "<div class='assign-badges has-tags'>" + sectionChips + "</div>" : "")
        + "<div class='quiz-actions'><button type='button' class='ghost-btn quiz-preview-btn' data-preview-quiz-id='" + escapeHtml(item.id) + "' aria-label='Preview as student: " + escapeHtml(item.title || "Untitled Quiz") + "'><i class='fa-solid fa-eye' aria-hidden='true'></i>Preview</button></div>"
        + "</div>"
        + "</article>";
    }).join("");

    // Add dashed New quiz card for Ongoing tab — mirrors lesson's New topic (only in published/ongoing)
    if (container.id === "ongoingList") {
      cardsHtml += "<button type='button' class='ghost-add-quiz' data-create-quiz aria-label='Create new quiz'><i class='fa-solid fa-plus' aria-hidden='true'></i><span>New quiz</span></button>";
    }

    container.innerHTML = cardsHtml;

    // whole card click → edit (like lesson topic click)
    container.querySelectorAll(".t-quiz-card").forEach(function (card) {
      var id = card.getAttribute("data-id");
      if (!id) return;
      function goEdit(e) {
        // ignore clicks on checkbox or preview button
        if (e.target && e.target.closest && (e.target.closest('input[type="checkbox"]') || e.target.closest('[data-preview-quiz-id]'))) return;
        if (state.quizSelecting) {
          var cb = card.querySelector('input[data-select-quiz]');
          if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change', { bubbles: true })); }
          return;
        }
        // Card click opens the detail drawer (parity with a topic card), which
        // carries Edit / Publish / Assign / Archive.
        openQuizDrawer(id);
      }
      card.addEventListener("click", goEdit);
      card.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); goEdit(e); }
      });
      // keep existing archive/roster/copy via context menu? For parity, add hidden actions via double-click or menu
      // For now, keep card click as primary Edit; other actions remain via menu on card hover (we keep hidden buttons for a11y)
    });

    // ghost add
    var ghost = container.querySelector(".ghost-add-quiz");
    if (ghost) ghost.addEventListener("click", function () { window.location.href = "teacherQuiz-create.html"; });

    bindQuizCardButtons(container);
    container.querySelectorAll(".quiz-roster-btn").forEach(function (button) {
      button.addEventListener("click", function (e) {
        e.stopPropagation();
        openRosterModal(button.getAttribute("data-id") || "", button.getAttribute("data-title") || "Quiz");
      });
    });
    container.querySelectorAll(".quiz-copy-code-btn").forEach(function (button) {
      button.addEventListener("click", function (e) {
        e.stopPropagation();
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
      var archiveBtn = item.status === "archive"
        ? "<button type='button' class='ghost-btn quiz-unarchive-btn' data-id='" + escapeHtml(item.id) + "'>Unarchive</button>"
        : "<button type='button' class='ghost-btn quiz-archive-btn' data-id='" + escapeHtml(item.id) + "'>Archive</button>";
      return "<div class='quiz-table-row' role='row' data-id='" + escapeHtml(item.id) + "'>"
        + "<span class='c-check select-box' role='cell'><input type='checkbox' data-select-quiz='" + escapeHtml(item.id) + "' aria-label='Select " + escapeHtml(item.title || "Untitled Quiz") + "'" + checked + "></span>"
        + "<span class='c-title' role='cell'><span>" + escapeHtml(item.title || "Untitled Quiz") + "</span>"
        + ((item.sections || []).length ? "<span class='assign-badges has-tags'>" + (item.sections || []).map(function (s) { return "<span class='assign-tag'>" + escapeHtml(s) + "</span>"; }).join("") + "</span>" : "")
        + "</span>"
        + "<span class='c-meta' role='cell'>" + Number(item.questionCount || 0) + " questions</span>"
        + "<span class='c-meta' role='cell'>" + escapeHtml(dueText) + "</span>"
        + "<span class='c-actions' role='cell'><button type='button' class='ghost-btn quiz-edit-btn' data-id='" + escapeHtml(item.id) + "'>Edit</button>" + archiveBtn + "</span>"
        + "</div>";
    }).join("") + "</div>";
    bindQuizCardButtons(container);
  }
  function visibleQuizBoxes() {
    var active = document.querySelector('.quiz-tab-panel.is-active') || document;
    return Array.prototype.slice.call(active.querySelectorAll('input[data-select-quiz]'));
  }
  function activeQuizTabIsArchive() {
    var btn = document.querySelector('.quiz-tab-btn.is-active');
    return !!btn && btn.getAttribute('data-tab') === 'archive';
  }
  function isQuizArchived(q) {
    return !!(q && (q.status === "archived" || q.is_archived || q.isArchived));
  }
  function updateQuizBulkUI() {
    var n = state.quizSelected.size;
    if (elements.quizSelectCount) elements.quizSelectCount.textContent = n + " selected";
    // Delete lives on the Archive tab only: permanent removal should always
    // go through archiving first. This re-runs on every tab switch, so the
    // button follows automatically.
    var showDelete = activeQuizTabIsArchive();
    if (elements.quizBulkDeleteBtn) {
      elements.quizBulkDeleteBtn.style.display = showDelete ? "" : "none";
      elements.quizBulkDeleteBtn.disabled = n === 0;
      elements.quizBulkDeleteBtn.style.opacity = n === 0 ? "0.55" : "";
    }
    if (elements.quizBulkArchiveBtn) {
      elements.quizBulkArchiveBtn.disabled = n === 0;
      elements.quizBulkArchiveBtn.style.opacity = n === 0 ? "0.55" : "";
      // Label follows the active tab (lesson parity). Deriving it from the
      // selected items instead caused "Unarchive selected" to linger on the
      // Ended tab when selection carried over from the Archive tab.
      var isArchiveTab = activeQuizTabIsArchive();
      elements.quizBulkArchiveBtn.innerHTML = isArchiveTab
        ? '<i class="fa-solid fa-box-open" aria-hidden="true"></i> Unarchive selected'
        : '<i class="fa-solid fa-box-archive" aria-hidden="true"></i> Archive selected';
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
    ["ongoingList", "endedList", "draftList", "archiveList"].forEach(function (id) {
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
    // Selection carries across tabs by design, so enforce archive-only
    // deletion here too: only archived quizzes in the selection may go.
    var ids = Array.from(state.quizSelected).filter(function (id) {
      var q = (state.quizzes || []).find(function (item) { return String(item.id) === String(id); });
      return isQuizArchived(q);
    });
    if (!ids.length) {
      setActionFeedback("Only archived quizzes can be deleted .  archive them first.", "error");
      return;
    }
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
  async function archiveQuiz(id) {
    var quiz = (state.quizzes || []).find(function (q) { return String(q.id) === String(id); });
    if (!quiz) return;
    var go = await quizConfirmDialog({
      title: "Archive \"" + (quiz.title || "Quiz") + "\"?",
      body: "It will move to Archive and be hidden from students. You can unarchive it later.",
      confirmText: "Archive"
    });
    if (!go) return;
    setActionFeedback("Archiving…", "ok");
    try {
      var res = await window.supabase.from("quizzes").update({ status: "archived" }).eq("id", id);
      if (res.error) throw res.error;
      try {
        var lq = (state.quizzes || []).find(function (x) { return String(x.id) === String(id); });
        if (lq) lq.status = "archived";
      } catch (_) {}
      setActionFeedback("Archived.", "success");
      try { await loadQuizzes(); } catch (re) { try { console.error(re); } catch (_) {} }
      renderHome();
    } catch (e) {
      try { console.error("Archive quiz failed:", id, e); } catch (_) {}
      setActionFeedback((e && e.message) || "Could not archive.", "error");
    }
  }
  async function unarchiveQuiz(id) {
    var quiz = (state.quizzes || []).find(function (q) { return String(q.id) === String(id); });
    if (!quiz) return;
    setActionFeedback("Unarchiving…", "ok");
    try {
      // restore to draft so teacher can re-publish or keep as draft
      var res = await window.supabase.from("quizzes").update({ status: "draft" }).eq("id", id);
      if (res.error) throw res.error;
      setActionFeedback("Unarchived .  now in Draft.", "success");
      await loadQuizzes();
      renderHome();
    } catch (e) {
      setActionFeedback((e && e.message) || "Could not unarchive.", "error");
    }
  }
  async function quizBulkArchive() {
    if (!state.quizSelected.size) return;
    var ids = Array.from(state.quizSelected);
    // Action follows the active tab (lesson parity): Archive tab restores,
    // every other tab archives. Archiving is idempotent, so act on the whole
    // selection.
    var isArchiveTab = activeQuizTabIsArchive();
    var targets = ids;
    if (isArchiveTab) {
      targets = ids.filter(function (id) {
        var q = (state.quizzes || []).find(function (x) { return String(x.id) === String(id); });
        return isQuizArchived(q);
      });
      if (!targets.length) {
        setActionFeedback("Nothing selected to unarchive.", "error");
        // Refresh in case the list was stale, selection is preserved.
        try { await loadQuizzes(); renderHome(); } catch (e) {}
        return;
      }
    }
    var go = await quizConfirmDialog({
      title: (isArchiveTab ? "Unarchive " : "Archive ") + targets.length + " quiz" + (targets.length === 1 ? "" : "zes") + "?",
      body: isArchiveTab ? "They will move back to Draft." : "They will move to Archive and be hidden from students.",
      confirmText: isArchiveTab ? "Unarchive" : "Archive"
    });
    if (!go) return;
    setActionFeedback((isArchiveTab ? "Unarchiving…" : "Archiving…"), "ok");
    var targetStatus = isArchiveTab ? "draft" : "archived";
    var doneIds = [], fail = 0, firstErr = "";
    for (var i = 0; i < targets.length; i++) {
      try {
        var res = await window.supabase.from("quizzes").update({ status: targetStatus }).eq("id", targets[i]);
        if (res.error) throw res.error;
        doneIds.push(targets[i]);
      } catch (e) {
        fail++;
        if (!firstErr) firstErr = (e && e.message) || "Update failed";
        try { console.error("Bulk archive quiz failed:", targets[i], e); } catch (_) {}
      }
    }
    // Optimistic local patch so counts move immediately even if reload lags.
    try {
      doneIds.forEach(function (id) {
        var q = (state.quizzes || []).find(function (x) { return String(x.id) === String(id); });
        if (q) q.status = targetStatus;
      });
    } catch (e) {}
    var verbPast = isArchiveTab ? "unarchived." : "archived.";
    if (fail) {
      setActionFeedback("Done " + doneIds.length + ", failed " + fail + (firstErr ? " .  " + String(firstErr).slice(0, 160) : "."), "error");
    } else {
      setActionFeedback(doneIds.length + " quiz" + (doneIds.length === 1 ? "" : "zes") + " " + verbPast, "success");
    }
    setQuizSelectMode(false);
    try { await loadQuizzes(); } catch (e) { try { console.error(e); } catch (_) {} }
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
    if (elements.quizBulkArchiveBtn) elements.quizBulkArchiveBtn.addEventListener("click", quizBulkArchive);
    // Selection persists across tabs, so re-sync the bulk bar label and the
    // select-all checkbox whenever the active tab changes.
    try {
      var quizTabBar = document.querySelector('.quiz-tab-bar');
      if (quizTabBar && !quizTabBar.dataset.bulkSyncBound) {
        quizTabBar.dataset.bulkSyncBound = '1';
        var syncBulkOnTabSwitch = function () { try { updateQuizBulkUI(); } catch (e) {} };
        quizTabBar.addEventListener('click', function () { setTimeout(syncBulkOnTabSwitch, 0); });
        quizTabBar.addEventListener('keydown', function () { setTimeout(syncBulkOnTabSwitch, 0); });
      }
    } catch (e) {}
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
    container.querySelectorAll("[data-preview-quiz-id]").forEach(function (button) {
      button.addEventListener("click", function (e) {
        try { e.stopPropagation(); } catch (err) {}
        openQuizPreview(button.getAttribute("data-preview-quiz-id") || "");
      });
    });
    container.querySelectorAll(".quiz-edit-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        var quizId = button.getAttribute("data-id") || "";
        window.location.href = "teacherQuiz-create.html?quizId=" + encodeURIComponent(quizId) + "&v=20260923f";
      });
    });
    container.querySelectorAll(".quiz-archive-btn").forEach(function (button) {
      button.addEventListener("click", function (e) {
        e.stopPropagation();
        var id = button.getAttribute("data-id") || "";
        archiveQuiz(id);
      });
    });
    container.querySelectorAll(".quiz-unarchive-btn").forEach(function (button) {
      button.addEventListener("click", function (e) {
        e.stopPropagation();
        var id = button.getAttribute("data-id") || "";
        unarchiveQuiz(id);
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
    if (ms == null || !isFinite(ms) || ms < 0) return ". ";
    var totalSec = Math.floor(ms / 1000);
    if (totalSec < 60) return totalSec + "s";
    var mins = Math.floor(totalSec / 60);
    if (mins < 60) return mins + "m";
    return Math.floor(mins / 60) + "h " + (mins % 60) + "m";
  }

  function rosterStatusFor(row, durationMs, nowMs) {
    var st = String(row.status || "").toLowerCase();
    // Legacy rows written before grading became fully automatic. Their auto
    // score was already computed at submit time, so they are simply complete;
    // nothing is waiting on a human any more.
    if (st === "submitted" || st === "pending_review") return { key: "completed", label: "Completed" };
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
    return ". ";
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
    var ended = [];
    var archive = [];

    var assignmentByQuiz = {};
    state.assignments.forEach(function (item) {
      if (!assignmentByQuiz[item.quizId]) {
        assignmentByQuiz[item.quizId] = [];
      }
      assignmentByQuiz[item.quizId].push(item);
    });

    var all = state.quizzes.map(function (quiz) {
      var linked = assignmentByQuiz[quiz.id] || [];
    var sectionNames = sectionsForQuiz(quiz.id);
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
      // Class/assignment codes only: the quiz's own share code is gone, so it is
    // no longer appended here.
    var joinCodes = Array.from(new Set(assignmentCodes.filter(Boolean)));

      var isArchived = quiz.status === "archived" || quiz.is_archived === true || quiz.isArchived === true;
      var derivedStatus = "draft";
      if (isArchived) derivedStatus = "archive";
      else if (quiz.status === "draft") derivedStatus = "draft";
      else if (nearestDue != null && nearestDue <= nowMs) derivedStatus = "ended";
      else if (quiz.status === "published") derivedStatus = "ongoing";
      else if (quiz.status) derivedStatus = "ongoing";

      var base = {
        id: quiz.id,
        title: quiz.title,
        type: quiz.type,
        questionCount: quiz.questionCount,
        status: derivedStatus,
        rawStatus: quiz.status,
        dueAt: dueAt,
        joinCodes: joinCodes,
        sections: sectionNames
      };

      if (derivedStatus === "archive") archive.push(base);
      else if (derivedStatus === "draft") draft.push(base);
      else if (derivedStatus === "ended") ended.push(base);
      else if (derivedStatus === "ongoing") ongoing.push(base);

      return base;
    });

    return {
      draft: draft,
      ongoing: ongoing,
      ended: ended,
      archive: archive,
      all: all
    };
  }

  async function loadAssignments() {
    state.assignments = [];
    state.classTitles = state.classTitles || {};
    try {
      var res = await window.supabase
        .from("quiz_assignments")
        .select("*")
        .limit(500);
      if (res && res.error) throw res.error;
      state.assignments = res.data || [];
      var classIds = [];
      state.assignments.forEach(function (a) {
        var cid = a.class_id || a.classId;
        if (cid && classIds.indexOf(cid) === -1) classIds.push(cid);
      });
      if (classIds.length) {
        var cRes = await window.supabase.from("classes").select("id,title").in("id", classIds);
        (cRes.data || []).forEach(function (c) { state.classTitles[c.id] = c.title || "Section"; });
      }
    } catch (e) {
      console.error("Error loading quiz assignments:", e);
      state.assignments = [];
    }
  }

  // Section titles a quiz was posted to (empty when posted nowhere).
  function sectionsForQuiz(quizId) {
    var names = [];
    (state.assignments || []).forEach(function (a) {
      if (String(a.quiz_id || a.quizId || "") !== String(quizId)) return;
      var t = (state.classTitles || {})[a.class_id || a.classId];
      if (t && names.indexOf(t) === -1) names.push(t);
    });
    return names;
  }

  // ---- Quiz detail drawer -------------------------------------------------
  // Mirrors the topic drawer on Lesson Management: a quiz card opens details
  // and actions instead of jumping straight into the editor.
  var quizDrawerEls = function () {
    return {
      drawer: document.getElementById("quizDetailDrawer"),
      backdrop: document.getElementById("quizDrawerBackdrop"),
      title: document.getElementById("quizDrawerTitle"),
      pillRow: document.getElementById("quizDrawerPillRow"),
      meta: document.getElementById("quizDrawerMeta"),
      roster: document.getElementById("quizDrawerRoster"),
      submissions: document.getElementById("quizDrawerSubmissionList"),
      sectionFilter: document.getElementById("quizDrawerSectionFilter"),
      publish: document.getElementById("quizDrawerPublishBtn"),
      preview: document.getElementById("quizDrawerPreviewBtn"),
      archive: document.getElementById("quizDrawerArchiveBtn"),
      restore: document.getElementById("quizDrawerRestoreBtn"),
      edit: document.getElementById("quizDrawerEditBtn"),
      assign: document.getElementById("quizDrawerAssignBtn"),
      close: document.getElementById("quizDrawerCloseBtn")
    };
  };

  function quizStatusPillClass(status) {
    var s = String(status || "draft").toLowerCase();
    if (s === "published") return "published";
    if (s === "pending" || s === "in_progress") return "pending";
    if (s === "archived") return "archived";
    return "draft";
  }

  function showQuizDrawer(open) {
    var d = quizDrawerEls();
    if (d.drawer) {
      d.drawer.classList.toggle("is-open", !!open);
      d.drawer.setAttribute("aria-hidden", open ? "false" : "true");
    }
    if (d.backdrop) d.backdrop.classList.toggle("is-open", !!open);
    if (open && d.close) d.close.focus();
  }

  function closeQuizDrawer() {
    state.drawerQuizId = null;
    showQuizDrawer(false);
  }

  function currentDrawerQuiz() {
    if (!state.drawerQuizId) return null;
    return (state.quizzes || []).filter(function (q) {
      return String(q.id) === String(state.drawerQuizId);
    })[0] || null;
  }
  function isQuizArchived(q) { return !!(q && (String(q.status || "").toLowerCase() === "archived" || q.is_archived || q.isArchived)); }
  function syncQuizDrawerLock(quiz) {
    var d = quizDrawerEls();
    var archived = isQuizArchived(quiz);
    [["edit", "Restore to edit"], ["publish", "Restore to change status"], ["assign", "Restore to post"]].forEach(function (pair) {
      var btn = d[pair[0]];
      if (!btn) return;
      btn.disabled = archived;
      btn.setAttribute("aria-disabled", archived ? "true" : "false");
      btn.title = archived ? pair[1] : "";
      btn.style.opacity = archived ? "0.55" : "";
    });
    var statusLower = String((quiz && quiz.status) || "draft").toLowerCase();
    var isDraft = statusLower !== "published" && !archived;
    if (d.assign && !archived) {
      d.assign.disabled = isDraft;
      d.assign.setAttribute("aria-disabled", isDraft ? "true" : "false");
      d.assign.title = isDraft ? "Publish before assigning to class" : "";
      d.assign.style.opacity = isDraft ? "0.55" : "";
    }
  }

  function openQuizDrawer(id) {
    state.drawerQuizId = id;
    state.drawerSectionId = "";
    renderQuizDrawer();
    showQuizDrawer(true);
  }

  function renderQuizDrawer() {
    var quiz = currentDrawerQuiz();
    var d = quizDrawerEls();
    if (!quiz) { closeQuizDrawer(); return; }
    var status = String(quiz.status || "draft");
    if (d.title) d.title.textContent = quiz.title || "Untitled Quiz";
    if (d.pillRow) {
      d.pillRow.innerHTML = "<span class='status-pill " + quizStatusPillClass(status) + "'>"
        + escapeHtml(status.charAt(0).toUpperCase() + status.slice(1)) + "</span>";
    }
    if (d.publish) {
      var label = d.publish.querySelector("span");
      if (label) label.textContent = status.toLowerCase() === "published" ? "Unpublish" : "Publish";
    }
    if (d.archive) {
      d.archive.innerHTML = status.toLowerCase() === "archived"
        ? "<i class='fa-solid fa-trash' aria-hidden='true'></i>Delete"
        : "<i class='fa-solid fa-box-archive' aria-hidden='true'></i>Archive";
    }
    if (d.restore) d.restore.hidden = status.toLowerCase() !== "archived";
    syncQuizDrawerLock(quiz);
    if (d.meta) {
      var bits = [];
      bits.push(quiz.questionCount + " question" + (quiz.questionCount === 1 ? "" : "s"));
      if (quiz.durationMinutes) bits.push(quiz.durationMinutes + " min");
      if (quiz.type) bits.push(escapeHtml(quiz.type));
      var metaHtml = "<p class='status-note'>" + bits.join(" \u00b7 ") + "</p>";
      var drawerSections = sectionsForQuiz(quiz.id);
      if (drawerSections.length) {
        metaHtml += "<p class='status-note quiz-origin-line'><i class='fa-solid fa-users' aria-hidden='true'></i> Sections: " + escapeHtml(drawerSections.join(", ")) + "</p>";
      }
      d.meta.innerHTML = metaHtml;
    }
    // Roster pane: name the sections when the quiz was posted, otherwise
    // state plainly that it has not been posted anywhere.
    if (d.roster) {
      var rosterSections = sectionsForQuiz(quiz.id);
      d.roster.innerHTML = rosterSections.length
        ? "<p class='status-note'>Posted to: " + escapeHtml(rosterSections.join(", ")) + "</p>"
        : "<p class='status-note'>Not posted to any section yet. Post it from the Sections page to see students here.</p>";
    }
    loadDrawerSubmissions();
  }

  // ---- Drawer student submissions -----------------------------------------
  // Mirrors the lesson drawer roster: every enrolled student with their status,
  // plus a section filter. Selecting a student opens their answers side by side
  // with the correct answers.

  function clampPct(value) {
    return Math.max(0, Math.min(100, Math.round(value)));
  }

  function quizAttemptPercent(row) {
    if (row.percent != null && isFinite(Number(row.percent))) return clampPct(Number(row.percent));
    if (row.score != null && isFinite(Number(row.score))) {
      var score = Number(row.score);
      return clampPct(score <= 1 ? score * 100 : score);
    }
    var earned = Number(row.earnedPoints);
    var total = Number(row.totalPoints);
    return total > 0 ? clampPct((earned / total) * 100) : null;
  }

  function quizAttemptUserKey(row) {
    return String(row.user_id != null ? row.user_id : (row.userId || ""));
  }

  function drawerStudentName(profile) {
    if (!profile) return "Student";
    return ((profile.firstname || "") + " " + (profile.lastname || "")).trim() || profile.email || "Student";
  }

  function paintDrawerSectionFilter() {
    var d = quizDrawerEls();
    if (!d.sectionFilter) return;
    var sections = state.drawerSections || [];
    d.sectionFilter.innerHTML = "<option value=''>All sections</option>" + sections.map(function (s) {
      return "<option value='" + escapeHtml(s.id) + "'>" + escapeHtml(s.title) + "</option>";
    }).join("");
    d.sectionFilter.value = state.drawerSectionId || "";
    d.sectionFilter.disabled = sections.length < 2;
  }

  async function loadDrawerSubmissions() {
    var quiz = currentDrawerQuiz();
    var d = quizDrawerEls();
    if (!quiz || !d.submissions) return;
    var token = ++state.drawerSubsToken;
    d.submissions.innerHTML = "<p class='status-note'>Loading submissions...</p>";
    try {
      var sb = window.supabase;
      var aRes = await sb.from("quiz_assignments").select("class_id").eq("quiz_id", quiz.id).limit(200);
      var classIds = [...new Set((aRes.data || []).map(function (r) { return r.class_id; }).filter(Boolean))];
      var titles = {};
      if (classIds.length) {
        var cRes = await sb.from("classes").select("id,title").in("id", classIds);
        (cRes.data || []).forEach(function (c) { titles[c.id] = c.title || "Section"; });
      }
      state.drawerSections = classIds.map(function (id) {
        return { id: id, title: titles[id] || "Section" };
      }).sort(function (a, b) { return a.title.localeCompare(b.title); });
      if (state.drawerSectionId && !state.drawerSections.some(function (s) {
        return String(s.id) === String(state.drawerSectionId);
      })) {
        state.drawerSectionId = "";
      }
      paintDrawerSectionFilter();
      if (!classIds.length) {
        d.submissions.innerHTML = "<p class='status-note'>Not posted to any section yet, so there are no submissions to show.</p>";
        return;
      }
      var activeClassIds = state.drawerSectionId ? [state.drawerSectionId] : classIds;
      var mRes = await sb.from("class_students").select("student_id,class_id").in("class_id", activeClassIds).limit(1000);
      var studentIds = [...new Set((mRes.data || []).map(function (r) { return r.student_id; }).filter(Boolean))];
      if (!studentIds.length) {
        d.submissions.innerHTML = "<p class='status-note'>No students are enrolled in the selected section yet.</p>";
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

      var settled = await Promise.all([
        sb.from("quiz_attempts").select("id,user_id,userId,quiz_id,quizId,status,percent,score,earnedPoints,totalPoints,submittedAt,startedAt,finished_at").eq("quizId", quiz.id).limit(800),
        sb.from("quiz_attempts").select("id,user_id,userId,quiz_id,quizId,status,percent,score,earnedPoints,totalPoints,submittedAt,startedAt,finished_at").eq("quiz_id", quiz.id).limit(800)
      ]);
      var seen = {};
      var byStudent = {};
      (settled[0].data || []).concat(settled[1].data || []).forEach(function (row) {
        if (!row || !row.id || seen[row.id]) return;
        seen[row.id] = true;
        var uid = quizAttemptUserKey(row);
        if (!uid || studentIds.indexOf(uid) === -1) return;
        var pct = quizAttemptPercent(row);
        var existing = byStudent[uid];
        if (!existing || (pct != null && (existing.pct == null || pct > existing.pct))) {
          byStudent[uid] = { attemptId: String(row.id), pct: pct, row: row };
        }
      });
      if (token !== state.drawerSubsToken) return;
      renderDrawerSubmissions(profiles, studentIds, byStudent, photos);
    } catch (e) {
      if (token !== state.drawerSubsToken) return;
      console.error("Unable to load quiz submissions:", e);
      d.submissions.innerHTML = "<p class='status-note'>Unable to load submissions right now.</p>";
    }
  }

  function avatarFor(sid, name, photos) {
    var url = photos ? photos[sid] : "";
    if (url) return "<span class='avatar-circle' aria-hidden='true'><img src='" + escapeHtml(url) + "' alt='' loading='lazy'></span>";
    var initials = String(name || "?").trim().split(/\s+/).map(function (w) { return w.charAt(0); }).join("").slice(0, 2).toUpperCase() || "?";
    return "<span class='avatar-circle' aria-hidden='true'>" + escapeHtml(initials) + "</span>";
  }
  function renderDrawerSubmissions(profiles, studentIds, byStudent, photos) {
    var d = quizDrawerEls();
    if (!d.submissions) return;
    var submitted = studentIds.filter(function (id) { return byStudent[id]; });
    var sorted = studentIds.slice().sort(function (a, b) {
      var pa = byStudent[a] ? (byStudent[a].pct == null ? -1 : byStudent[a].pct) : -2;
      var pb = byStudent[b] ? (byStudent[b].pct == null ? -1 : byStudent[b].pct) : -2;
      if (pa !== pb) return pb - pa;
      return drawerStudentName(profiles[a]).localeCompare(drawerStudentName(profiles[b]));
    });
    var head = "<p class='status-note' style='margin-bottom:10px;'>" + submitted.length + " of " + studentIds.length
      + " student" + (studentIds.length === 1 ? "" : "s") + " submitted</p>";
    d.submissions.innerHTML = head + sorted.map(function (sid) {
      var name = drawerStudentName(profiles[sid]);
      var avatar = avatarFor(sid, name, photos);
      var info = byStudent[sid];
      if (!info) {
        return "<div class='submission-row is-empty'><span class='submission-name'>" + avatar + escapeHtml(name)
          + "</span><span class='submission-meta'><span class='status-note'>Not submitted</span></span></div>";
      }
      var pct = info.pct;
      var tone = pct == null ? "" : (window.AssemblyLabGrading && window.AssemblyLabGrading.isPass(pct)
        ? "value-positive" : (pct >= 40 ? "value-warning" : "value-danger"));
      var scoreText = pct == null ? "Awaiting grade" : pct + "%";
      var when = formatDate(info.row.submittedAt || info.row.finished_at || info.row.startedAt);
      return "<button type='button' class='submission-row' data-attempt-id='" + escapeHtml(info.attemptId)
        + "' data-student-name='" + escapeHtml(name) + "' aria-label='View " + escapeHtml(name) + " answers'>"
        + "<span class='submission-name'>" + avatar + escapeHtml(name) + "</span>"
        + "<span class='submission-meta'>"
        + "<span class='submission-score " + tone + "'>" + escapeHtml(scoreText) + "</span>"
        + "<span class='status-note' style='white-space:nowrap;'>" + escapeHtml(when) + "</span>"
        + "<i class='fa-solid fa-chevron-right submission-chevron' aria-hidden='true'></i></span></button>";
    }).join("");
  }

  async function setQuizStatus(id, status) {
    var res = await window.supabase.from("quizzes").update({ status: status }).eq("id", id);
    if (res && res.error) throw res.error;
    await loadQuizzes();
    renderHome();
    if (state.drawerQuizId) renderQuizDrawer();
  }

  function wireQuizDrawer() {
    var d = quizDrawerEls();
    if (d.backdrop) d.backdrop.addEventListener("click", closeQuizDrawer);
    if (d.close) d.close.addEventListener("click", closeQuizDrawer);
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var drawer = document.getElementById("quizDetailDrawer");
      if (drawer && drawer.classList.contains("is-open")) closeQuizDrawer();
    });
    if (d.edit) d.edit.addEventListener("click", function () {
      if (!state.drawerQuizId) return;
      if (isQuizArchived(currentDrawerQuiz())) { setActionFeedback("Restore to edit this.", "error"); return; }
      window.location.href = "teacherQuiz-create.html?quizId=" + encodeURIComponent(state.drawerQuizId) + "&v=20260923f";
    });
    if (d.preview) d.preview.addEventListener("click", function () {
      if (!state.drawerQuizId) return;
      openQuizPreview(state.drawerQuizId);
    });
    if (d.assign) d.assign.addEventListener("click", function () {
      var q = currentDrawerQuiz();
      if (isQuizArchived(q)) { setActionFeedback("Restore to post this.", "error"); return; }
      if (q && String(q.status || "draft").toLowerCase() !== "published") { setActionFeedback("Publish this before assigning to class.", "error"); return; }
      window.location.href = "professor-sections.html";
    });
    if (d.publish) d.publish.addEventListener("click", async function () {
      var quiz = currentDrawerQuiz();
      if (!quiz) return;
      if (isQuizArchived(quiz)) { setActionFeedback("Restore to change status.", "error"); return; }
      var next = String(quiz.status).toLowerCase() === "published" ? "draft" : "published";
      try { await setQuizStatus(quiz.id, next); setActionFeedback(next === "published" ? "Quiz published." : "Quiz unpublished.", "ok"); }
      catch (e) { setActionFeedback("Could not change status.", "error"); }
    });
    if (d.restore && !d.restore.dataset.bound) {
      d.restore.dataset.bound = "1";
      d.restore.addEventListener("click", async function () {
        var quiz = currentDrawerQuiz();
        if (!quiz || !isQuizArchived(quiz)) return;
        try {
          await setQuizStatus(quiz.id, "draft");
          setActionFeedback("Quiz restored to draft.", "ok");
        } catch (e) { setActionFeedback("Could not restore this quiz.", "error"); }
      });
    }
    if (d.archive) d.archive.addEventListener("click", async function () {
      var quiz = currentDrawerQuiz();
      if (!quiz) return;
      var archived = String(quiz.status).toLowerCase() === "archived";
      try {
        if (archived) {
          if (!confirm("Permanently delete this quiz? This cannot be undone.")) return;
          var del = await window.supabase.from("quizzes").delete().eq("id", quiz.id);
          if (del && del.error) throw del.error;
          setActionFeedback("Quiz deleted.", "ok");
          closeQuizDrawer();
        } else {
          await setQuizStatus(quiz.id, "archived");
          setActionFeedback("Quiz archived.", "ok");
          closeQuizDrawer();
        }
      } catch (e) { setActionFeedback("Could not archive this quiz.", "error"); }
    });
    if (d.sectionFilter) {
      d.sectionFilter.addEventListener("change", function () {
        state.drawerSectionId = String(d.sectionFilter.value || "");
        loadDrawerSubmissions();
      });
    }
    if (d.submissions) {
      d.submissions.addEventListener("click", function (event) {
        var row = event.target && event.target.closest ? event.target.closest(".submission-row[data-attempt-id]") : null;
        if (!row) return;
        var attemptId = row.getAttribute("data-attempt-id") || "";
        if (!attemptId) return;
        var name = row.getAttribute("data-student-name") || "";
        window.location.href = "teacherQuiz-review.html?attemptId=" + encodeURIComponent(attemptId)
          + (name ? "&student=" + encodeURIComponent(name) : "");
      });
    }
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
    if (elements.closedCount) elements.closedCount.textContent = String(groups.ended.length);
    if (elements.quizTabCountOngoing) elements.quizTabCountOngoing.textContent = String(groups.ongoing.length);
    if (elements.quizTabCountEnded) elements.quizTabCountEnded.textContent = String(groups.ended.length);
    if (elements.quizTabCountDraft) elements.quizTabCountDraft.textContent = String(groups.draft.length);
    if (elements.quizTabCountArchive) elements.quizTabCountArchive.textContent = String(groups.archive.length);

    syncQuizViewChrome();
    renderQuizList(elements.ongoingList, groups.ongoing, "No ongoing quizzes.");
    renderQuizList(elements.endedList, groups.ended, "No ended quizzes yet.");
    renderQuizList(elements.draftList, groups.draft, "No draft quizzes yet.");
    renderQuizList(elements.archiveList, groups.archive, "No archived quizzes yet.");
    updateQuizBulkUI();
  }

  function attachEvents() {
    wireQuizDrawer();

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
    if (role !== "teacher" && role !== "professor" && role !== "guest") {
      window.location.href = role === "student" ? "student-home.html" : "/";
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
    openQuizDeepLink();
  }

  // Deep link (?quiz=<id>, e.g. from a notification): open the matching quiz
  // drawer once the teacher's quizzes have loaded. Unknown ids are ignored
  // so a plain visit behaves exactly as before.
  function openQuizDeepLink() {
    var qid = "";
    try { qid = new URLSearchParams(window.location.search).get("quiz") || ""; } catch (e) {}
    if (!qid) return;
    var known = (state.quizzes || []).some(function (q) { return String(q.id) === String(qid); });
    if (known) openQuizDrawer(qid);
  }

  (async function initializeWithSupabase() {
    try {
      var supabaseClient = window.supabase;
      if (!supabaseClient) {
        console.error("Teacher quiz home: supabase client not found");
        var fallback = elements.ongoingList || elements.draftList || elements.endedList || elements.archiveList;
        if (fallback) {
          fallback.innerHTML = "<div class='empty-illustration'><i class='fa-regular fa-folder-open'></i><p class='status-note'>Authentication not available.</p></div>";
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
