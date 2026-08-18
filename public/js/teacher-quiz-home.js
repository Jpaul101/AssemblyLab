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
    pendingReviewCount: document.getElementById("pendingReviewCount"),
    pendingReviewList: document.getElementById("pendingReviewList"),
    manualReviewModal: document.getElementById("manualReviewModal"),
    manualReviewTitle: document.getElementById("manualReviewTitle"),
    manualReviewMeta: document.getElementById("manualReviewMeta"),
    manualReviewBody: document.getElementById("manualReviewBody"),
    manualReviewFeedback: document.getElementById("manualReviewFeedback"),
    manualReviewSaveBtn: document.getElementById("manualReviewSaveBtn"),
    manualReviewCloseBtn: document.getElementById("manualReviewCloseBtn")
  };

  const state = {
    user: null,
    quizzes: [],
    assignments: [],
    pendingReviews: [],
    activeManualAttempt: null
  };

  state.sampleReady = null;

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

    container.innerHTML = items.map(function (item) {
      var dueText = item.dueAt ? ("Due: " + formatDate(item.dueAt)) : "No due date";
      var statusText = item.status || "draft";
      var joinCodes = Array.isArray(item.joinCodes) ? item.joinCodes : [];
      var joinCodeText = joinCodes.length ? ("Join code: " + joinCodes[0]) : "No join code yet";
      return ""
        + "<article class='quiz-home-item'>"
        + "<h4>" + escapeHtml(item.title || "Untitled Quiz") + "</h4>"
        + "<p>" + escapeHtml(item.type || "General") + " \u2022 " + Number(item.questionCount || 0) + " questions</p>"
        + "<p>Status: " + escapeHtml(statusText) + " \u2022 " + escapeHtml(dueText) + "</p>"
        + "<p>" + escapeHtml(joinCodeText) + "</p>"
        + "<div style='margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;'>"
        + "<button class='ghost-btn quiz-edit-btn' data-id='" + escapeHtml(item.id) + "'>Edit</button>"
        + (joinCodes.length ? "<button class='ghost-btn quiz-copy-code-btn' data-code='" + escapeHtml(joinCodes[0]) + "'>Copy Code</button>" : "")
        + "</div>"
        + "</article>";
    }).join("");

    container.querySelectorAll(".quiz-edit-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        var quizId = button.getAttribute("data-id") || "";
        window.location.href = "teacherQuiz-create.html?quizId=" + encodeURIComponent(quizId);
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

  function renderPendingReviews() {
    if (elements.pendingReviewCount) {
      elements.pendingReviewCount.textContent = String((state.pendingReviews || []).length);
    }

    if (!elements.pendingReviewList) return;

    if (!state.pendingReviews.length) {
      elements.pendingReviewList.innerHTML = ""
        + "<div class='empty-illustration pending-empty'>"
        + "<i class='fa-regular fa-circle-check' aria-hidden='true'></i>"
        + "<p class='status-note'>No pending manual reviews right now.</p>"
        + "</div>";
      return;
    }

    elements.pendingReviewList.innerHTML = state.pendingReviews.map(function (item) {
      var submittedText = item.submittedAt ? formatDate(item.submittedAt) : "No date";
      var scoreLabel = Number(item.earnedPoints || 0) + "/" + Number(item.autoGradablePoints || 0) + " auto";
      return ""
        + "<article class='quiz-home-item'>"
        + "<h4>" + escapeHtml(item.quizTitle || "Untitled Quiz") + "</h4>"
        + "<p>Student: " + escapeHtml(item.studentName || item.userEmail || "Unknown") + "</p>"
        + "<p>Submitted: " + escapeHtml(submittedText) + "</p>"
        + "<p>Status: Pending review \u2022 Auto score: " + escapeHtml(scoreLabel) + "</p>"
        + "<div style='margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;'>"
        + "<button class='ghost-btn manual-review-btn' data-attempt-id='" + escapeHtml(item.attemptId) + "'>Review Attempt</button>"
        + "</div>"
        + "</article>";
    }).join("");
  }

  function closeManualReviewModal() {
    state.activeManualAttempt = null;
    if (elements.manualReviewModal) {
      elements.manualReviewModal.classList.remove("show");
    }
    if (elements.manualReviewBody) {
      elements.manualReviewBody.innerHTML = "";
    }
    if (elements.manualReviewFeedback) {
      elements.manualReviewFeedback.textContent = "";
    }
  }

  async function openManualReview(attemptId) {
    var summary = (state.pendingReviews || []).find(function (item) {
      return String(item.attemptId) === String(attemptId);
    });

    if (!summary) {
      setActionFeedback("Attempt not found in pending queue.", "error");
      return;
    }

    if (!elements.manualReviewModal || !elements.manualReviewBody) return;

    elements.manualReviewBody.innerHTML = "<p class='status-note'>Loading attempt details...</p>";
    elements.manualReviewModal.classList.add("show");
    if (elements.manualReviewFeedback) {
      elements.manualReviewFeedback.textContent = "";
    }

    try {
      var { data: attemptData, error: attemptError } = await window.supabase
        .from("quiz_attempts")
        .select("*")
        .eq("id", summary.attemptId)
        .single();

      if (attemptError || !attemptData) {
        elements.manualReviewBody.innerHTML = "<p class='status-note'>Attempt details not found.</p>";
        return;
      }

      var answers = attemptData.answers || {};
      var manualEntries = Object.keys(answers).map(function (questionId) {
        var row = answers[questionId] || {};
        var mode = String((row.gradingRule && row.gradingRule.mode) || "").toLowerCase();
        if (mode !== "manual") return null;

        return {
          questionId: questionId,
          prompt: String(row.prompt || "Question"),
          answerText: row.answer == null ? "(no answer submitted)" : String(row.answer),
          maxPoints: Math.max(1, Number(row.points || 1) || 1),
          existingScore: row.earnedPoints == null ? "" : String(row.earnedPoints)
        };
      }).filter(Boolean);

      if (!manualEntries.length) {
        elements.manualReviewBody.innerHTML = "<p class='status-note'>No manual-review questions found in this attempt.</p>";
        return;
      }

      if (elements.manualReviewTitle) {
        elements.manualReviewTitle.textContent = "Manual Review: " + (summary.quizTitle || "Quiz");
      }
      if (elements.manualReviewMeta) {
        elements.manualReviewMeta.textContent = (summary.studentName || summary.userEmail || "Student") + " \u2022 Submitted " + formatDate(summary.submittedAt);
      }

      elements.manualReviewBody.innerHTML = manualEntries.map(function (entry, index) {
        return ""
          + "<div class='review-item'>"
          + "<h4 style='margin:0;'>Q" + (index + 1) + ": " + escapeHtml(entry.prompt) + "</h4>"
          + "<div class='review-answer'>" + escapeHtml(entry.answerText) + "</div>"
          + "<div class='review-score-row'>"
          + "<label for='manual_score_" + escapeHtml(entry.questionId) + "'>Score</label>"
          + "<input id='manual_score_" + escapeHtml(entry.questionId) + "' type='number' min='0' max='" + entry.maxPoints + "' step='0.01' value='" + escapeHtml(entry.existingScore) + "' data-manual-score='1' data-question-id='" + escapeHtml(entry.questionId) + "' data-max-points='" + entry.maxPoints + "'>"
          + "<span class='status-note'>/ " + entry.maxPoints + "</span>"
          + "</div>"
          + "</div>";
      }).join("");

      state.activeManualAttempt = {
        summary: summary,
        attemptData: attemptData,
        manualEntries: manualEntries
      };
    } catch (error) {
      console.error("Unable to load manual review attempt:", error);
      elements.manualReviewBody.innerHTML = "<p class='status-note'>Unable to load this attempt right now.</p>";
    }
  }

  async function saveManualReview() {
    if (!state.activeManualAttempt) return;

    var attemptId = state.activeManualAttempt.summary.attemptId;
    var manualEntries = state.activeManualAttempt.manualEntries || [];
    var attemptData = state.activeManualAttempt.attemptData || {};

    var inputs = elements.manualReviewBody.querySelectorAll("input[data-manual-score='1']");
    var manualScores = {};
    var manualPoints = 0;

    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      var questionId = String(input.getAttribute("data-question-id") || "").trim();
      var maxPoints = Math.max(0, Number(input.getAttribute("data-max-points") || 0) || 0);
      var score = Number(input.value);
      if (isNaN(score)) {
        if (elements.manualReviewFeedback) {
          elements.manualReviewFeedback.textContent = "Please enter a valid numeric score for each manual question.";
          elements.manualReviewFeedback.style.color = "#b91c1c";
        }
        return;
      }
      score = Math.max(0, Math.min(maxPoints, score));
      score = Math.round(score * 100) / 100;
      manualPoints += score;
      manualScores[questionId] = { earnedPoints: score, reviewedBy: state.user.uid };
    }

    var totalPoints = Math.max(1, Number(attemptData.totalPoints || 0) || manualEntries.reduce(function (sum, entry) {
      return sum + Number(entry.maxPoints || 0);
    }, 0));
    var autoOnlyPoints = Math.max(0, Number(attemptData.earnedPoints || 0) || 0);
    var finalEarned = Math.round(Math.min(totalPoints, autoOnlyPoints + manualPoints) * 100) / 100;
    var finalPercent = Math.round((finalEarned / totalPoints) * 100);

    var patch = {
      status: "submitted",
      manualReviewCount: 0,
      earnedPoints: finalEarned,
      autoGradablePoints: totalPoints,
      percent: finalPercent,
      manualReviewedAt: new Date().toISOString(),
      manualReviewedByUid: state.user.uid,
      manualReviewedByEmail: state.user.email || ""
    };

    if (elements.manualReviewSaveBtn) {
      elements.manualReviewSaveBtn.disabled = true;
      elements.manualReviewSaveBtn.textContent = "Saving...";
    }
    if (elements.manualReviewFeedback) {
      elements.manualReviewFeedback.textContent = "Saving review...";
      elements.manualReviewFeedback.style.color = "#0f766e";
    }

    try {
      // PostgREST cannot patch nested JSON keys via dotted field names, so
      // read the answers JSON, merge the manual scores in JS, and write the
      // whole object back.
      var { data: currentRow, error: fetchError } = await window.supabase
        .from("quiz_attempts")
        .select("id, answers")
        .eq("id", attemptId)
        .maybeSingle();
      if (fetchError) throw fetchError;

      var answers = currentRow && currentRow.answers && typeof currentRow.answers === "object"
        ? currentRow.answers
        : {};
      Object.keys(manualScores).forEach(function (questionId) {
        var entry = answers[questionId];
        if (!entry || typeof entry !== "object") {
          entry = {};
          answers[questionId] = entry;
        }
        entry.earnedPoints = manualScores[questionId].earnedPoints;
        entry.reviewedBy = manualScores[questionId].reviewedBy;
      });

      var updatePayload = Object.assign({}, patch, { answers: answers });

      var { error: updateError } = await window.supabase
        .from("quiz_attempts")
        .update(updatePayload)
        .eq("id", attemptId);

      if (updateError) throw updateError;

      closeManualReviewModal();
      await loadPendingManualReviews();
      renderPendingReviews();
      setActionFeedback("Manual review saved. Final score: " + finalEarned + "/" + totalPoints + " (" + finalPercent + "%).", "ok");
    } catch (error) {
      console.error("Unable to save manual review:", error);
      if (elements.manualReviewFeedback) {
        elements.manualReviewFeedback.textContent = "Unable to save review right now.";
        elements.manualReviewFeedback.style.color = "#b91c1c";
      }
    } finally {
      if (elements.manualReviewSaveBtn) {
        elements.manualReviewSaveBtn.disabled = false;
        elements.manualReviewSaveBtn.textContent = "Save Review";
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

  async function loadPendingManualReviews() {
    try {
      var { data: quizAttempts, error: attemptsError } = await window.supabase
        .from("quiz_attempts")
        .select("*")
        .eq("status", "pending_review")
        .limit(200);

      if (attemptsError) {
        console.error("Error loading pending reviews:", attemptsError);
        state.pendingReviews = [];
        return;
      }

      var teacherQuizIds = new Set((state.quizzes || []).map(function (q) {
        return String(q.id || "");
      }).filter(Boolean));

      var directRows = (quizAttempts || []).filter(function (data) {
        var quizId = String(data.quizId || "").trim();
        return quizId && teacherQuizIds.has(quizId);
      }).map(function (data) {
        return {
          attemptId: String(data.id || ""),
          classPath: "",
          classId: "",
          className: "Direct / Quiz Bank",
          assignmentId: "",
          quizTitle: String(data.quizTitle || "Untitled Quiz"),
          userEmail: String(data.userEmail || ""),
          studentName: String(data.studentName || ""),
          submittedAt: getTimeMs(data.submittedAt),
          earnedPoints: Number(data.earnedPoints || 0),
          autoGradablePoints: Number(data.autoGradablePoints || 0),
          status: String(data.status || "pending_review")
        };
      });

      state.pendingReviews = directRows.sort(function (a, b) {
        var aMs = a.submittedAt || 0;
        var bMs = b.submittedAt || 0;
        return bMs - aMs;
      });
    } catch (error) {
      console.error("Unable to load pending reviews:", error);
      state.pendingReviews = [];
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
        questionCount: Array.isArray(data.questions) ? data.questions.length : 0,
        shareCode: String(data.share_code || data.shareCode || "").trim().toUpperCase(),
        dueAtMs: getTimeMs(data.dueAt || data.publishDueAt || data.deadline || null),
        createdAt: data.createdAt || null
      };
    });
  }

  function renderHome() {
    var groups = mergeAssignmentData();

    if (elements.totalQuizCount) elements.totalQuizCount.textContent = String(groups.all.length);
    if (elements.draftCount) elements.draftCount.textContent = String(groups.draft.length);
    if (elements.ongoingCount) elements.ongoingCount.textContent = String(groups.ongoing.length);
    if (elements.closedCount) elements.closedCount.textContent = String(groups.closed.length);

    renderCards(elements.draftList, groups.draft, "No draft quizzes yet.");
    renderCards(elements.ongoingList, groups.ongoing, "No ongoing published quizzes.");
    renderCards(elements.closedList, groups.closed, "No deadline-completed quizzes yet.");
    renderCards(elements.allQuizList, groups.all, "No quizzes created yet.");
    renderPendingReviews();
  }

  function attachEvents() {
    if (elements.createQuizBtn) {
      elements.createQuizBtn.addEventListener("click", function () {
        window.location.href = "teacherQuiz-create.html";
      });
    }

    if (elements.pendingReviewList) {
      elements.pendingReviewList.addEventListener("click", function (event) {
        var button = event.target.closest(".manual-review-btn");
        if (!button) return;
        var attemptId = button.getAttribute("data-attempt-id") || "";
        openManualReview(attemptId);
      });
    }

    if (elements.manualReviewCloseBtn) {
      elements.manualReviewCloseBtn.addEventListener("click", closeManualReviewModal);
    }
    if (elements.manualReviewModal) {
      elements.manualReviewModal.addEventListener("click", function (event) {
        if (event.target === elements.manualReviewModal) {
          closeManualReviewModal();
        }
      });
    }
    if (elements.manualReviewSaveBtn) {
      elements.manualReviewSaveBtn.addEventListener("click", saveManualReview);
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
      window.location.href = role === "student" ? "student-dashboard.html" : "landingPage.html";
      return;
    }

    attachEvents();
    showPublishRedirectNotice();
    await loadQuizzes();
    await Promise.all([loadAssignments(), loadPendingManualReviews()]);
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