(function () {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const DEADLINE_MAX_DAYS = 365; // cap deadlines at 1 year

  // Test hook for scripts/emu-conformance/quiz-draft-guard-spec.cjs.
  if (typeof window !== "undefined") window.__quizCreateInternals = {};

  const state = {
    user: null,
    userDisplayName: "",
    editQuizId: null,
    // Settings of the quiz being edited, so a save keeps unrelated keys.
    editSettings: null
  };

  // Live status of the quiz being edited. saveQuiz() consults it so a plain Save
  // cannot silently un-publish a quiz that is already live in a class — the class
  // assignment points at this row, so demoting it to draft made the class show the
  // previous version (or lose it) and re-posting looked like the only option.
  var currentQuizStatus = "draft";

  const confirmModalState = {
    open: false,
    busy: false,
    onConfirm: null
  };

  function parseEditQuizId() {
    const params = new URLSearchParams(window.location.search);
    return String(params.get("quizId") || "").trim() || null;
  }

  function getQuestions() {
    // Fallback local array if inline script has not yet initialized
    if (!Array.isArray(window.teacherQuizQuestions)) {
      window.teacherQuizQuestions = [];
    }
    return window.teacherQuizQuestions;
  }

  // Stored question -> builder item. Starts from the stored record so the
  // auto-grading payloads survive: gradingKind / cases / expectedOutput /
  // starterCode / expectedCode / sampleInput / backend / testCases must not be
  // dropped, or re-editing a code question silently breaks its grading.
  // Exposed as window.__builderItemFromStored for the round-trip spec.
  function builderItemFromStored(raw, index) {
    raw = raw || {};
    var item = Object.assign({}, raw);
    item.id = String(raw.id || ("q" + ((index || 0) + 1)));
    item.type = String(raw.type || "short-answer");
    item.prompt = String(raw.prompt || "");
    item.points = Math.max(1, Number(raw.points || 1) || 1);
    item.code = String(raw.code || raw.starterCode || "");
    item.options = Array.isArray(raw.options) ? raw.options.slice() : [];
    item.correctIndex = Number.isInteger(raw.correctIndex) ? raw.correctIndex : 0;
    item.answer = String(raw.correctAnswer || raw.answer || "");
    item.correctAnswer = String(raw.correctAnswer || raw.answer || "");
    item.gradingMode = String((raw.gradingRule && raw.gradingRule.mode) || (raw.type === "multiple-choice" ? "exact" : "keyword"));
    item.passThreshold = Number((raw.gradingRule && raw.gradingRule.passThreshold) || 70);
    item.regex = String((raw.gradingRule && raw.gradingRule.regex) || "");
    if (item.type === "code-output") {
      // Keep the starter scaffold (with its "____" blanks) distinct from the
      // reference solution; fall back to the reference for older records.
      item.starterCode = String(raw.starterCode != null && String(raw.starterCode).trim() !== ""
        ? raw.starterCode
        : (raw.code || ""));
      if (raw.gradingKind === "io") {
        item.gradingKind = "io";
        item.gradingMode = "io";
        item.cases = (Array.isArray(raw.cases) ? raw.cases : []).map(function (c, ci) {
          c = c || {};
          return {
            id: String(c.id || ("c" + (ci + 1))),
            input: String(c.input == null ? "" : c.input),
            output: String(c.output == null ? "" : c.output),
            visible: !!c.visible
          };
        });
      } else if (raw.gradingKind === "completion") {
        item.gradingKind = "completion";
        item.gradingMode = "completion";
        item.expectedCode = String(raw.expectedCode || raw.code || "");
        item.expectedOutput = String(raw.expectedOutput || "");
        item.sampleInput = String(raw.sampleInput == null ? "" : raw.sampleInput);
        item.sampleOutput = item.expectedOutput;
      }
    }
    return item;
  }
  if (typeof window !== "undefined") window.__quizCreateInternals.builderItemFromStored = builderItemFromStored;

  function normalizeQuestionsForSave() {
    var questions = getQuestions();
    return questions.map(function (question, index) {
      var normalized = {
        id: question.id || ("q" + (index + 1)),
        type: String(question.type || "short-answer"),
        prompt: String(question.prompt || "").trim(),
        points: Math.max(1, Number(question.points || 1) || 1)
      };
      if (question.type === "multiple-choice" || question.type === "true-false") {
        var isTrueFalse = question.type === "true-false";
        var options = (question.options || []).map(function (optionText) {
          return String(optionText || "").trim();
        }).filter(Boolean);

        // True/False drafts may only carry an answer; expand them into the
        // canonical two-option shape the student grader expects.
        if (isTrueFalse && options.length < 2) {
          options = ["True", "False"];
          normalized.correctIndex = String(question.answer || "").trim().toLowerCase() === "false" ? 1 : 0;
          normalized.correctAnswer = normalized.correctIndex === 1 ? "False" : "True";
        } else {
          normalized.correctIndex = Number.isInteger(question.correctIndex) ? question.correctIndex : 0;
          normalized.correctAnswer = String(question.answer || "").trim();
        }
        normalized.options = options;
        normalized.gradingRule = { mode: "exact", passThreshold: 100 };
      } else {
        var mode = String(question.gradingMode || "keyword").trim();
        normalized.correctAnswer = String(question.answer || question.correctAnswer || "").trim();
        normalized.gradingRule = {
          mode: mode,
          passThreshold: mode === "exact" ? 100 : Number(question.passThreshold || 70),
          keywords: normalized.correctAnswer.split(",").map(function (item) { return item.trim(); }).filter(Boolean),
          regex: String(question.regex || "").trim()
        };
      }
      if (question.type === "code-output") {
        normalized.code = String(question.code || question.starterCode || "").trim();
        // Keep starter distinct from the reference solution so scaffolds with
        // ____ blanks survive round-trip edits.
        normalized.starterCode = String(question.starterCode != null && String(question.starterCode).trim() !== "" ? question.starterCode : question.code || "").trim();
        normalized.gradingRule = question.gradingKind === "io"
          ? { mode: "code-io", passThreshold: 100 }
          : question.gradingKind === "completion"
            ? { mode: "code-completion", passThreshold: 100 }
            : { mode: "testcases", passThreshold: 100 };
        if (question.gradingKind === "io") {
          normalized.gradingKind = "io";
          normalized.gradingMode = "io";
          normalized.cases = (Array.isArray(question.cases) ? question.cases : []).map(function (c, i) {
            return { id: String(c.id || ("c" + (i + 1))), input: String(c.input == null ? "" : c.input), output: String(c.output == null ? "" : c.output), visible: !!c.visible };
          }).filter(function (c) { return c.id && String(c.output).trim() !== ""; });
          normalized.answer = "auto: " + normalized.cases.length + " cases";
          normalized.backend = "8086";
        } else if (question.gradingKind === "completion") {
          normalized.gradingKind = "completion";
          normalized.gradingMode = "completion";
          normalized.expectedCode = String(question.expectedCode || question.code || "").trim();
          normalized.expectedOutput = String(question.expectedOutput || "").trim();
          normalized.sampleInput = String(question.sampleInput == null ? "" : question.sampleInput);
          normalized.sampleOutput = normalized.expectedOutput;
          normalized.answer = "auto: completion";
          normalized.backend = "8086";
        } else {
          normalized.testCases = Array.isArray(question.testCases) ? question.testCases : [];
          normalized.correctAnswer = "auto: " + normalized.testCases.length + " cases";
        }
      } else if (question.type === "code-snippet") normalized.code = String(question.code || "").trim();
      return normalized;
    }).filter(function (question) { return Boolean(question.prompt); });
  }

  function validateQuizForSave() {
    var errors = [];
    var titleEl = document.getElementById("quizTitleInput");
    var title = String(titleEl ? titleEl.value : "").trim();

    if (!title) errors.push("Quiz title is required.");

    validateDeadline(errors);

    var questions = getQuestions();
    if (!questions.length) errors.push("Add at least one question.");

    questions.forEach(function (question, index) {
      var label = "Question " + (index + 1);
      if (!String(question.prompt || "").trim()) errors.push(label + ": prompt is required.");
      if (Number(question.points || 0) < 1) errors.push(label + ": points must be at least 1.");
      if (question.type === "multiple-choice") {
        var normalizedOptions = (question.options || []).map(function (item) { return String(item || "").trim(); });
        var validOptions = normalizedOptions.filter(Boolean);
        if (validOptions.length < 2) errors.push(label + ": at least two non-empty options are required.");
        var idx = Number(question.correctIndex);
        if (!Number.isInteger(idx) || !normalizedOptions[idx]) errors.push(label + ": selected correct option cannot be blank.");
      } else if (question.type === "true-false") {
        var tfAnswer = String(question.answer || "").trim().toLowerCase();
        if (tfAnswer !== "true" && tfAnswer !== "false") {
          errors.push(label + ": select True or False as the correct answer.");
        }
      } else if (question.type !== "code-output") {
        // short-answer and code-snippet are graded against a reference answer
        // (keyword coverage, exact match or regex). Without one the question is
        // not gradable at all, so publishing it would hand students a question
        // that can never be scored.
        if (!String(question.answer || question.correctAnswer || "").trim()) {
          errors.push(label + ": provide a reference answer so this question can be auto-graded.");
        }
      } else if (question.type === "code-output") {
        if (question.gradingKind === "io") {
          var ioCases = Array.isArray(question.cases) ? question.cases : [];
          if (!ioCases.length) errors.push(label + ": add at least one input/output test case.");
          ioCases.forEach(function (c, ci) {
            if (!String(c.output || "").trim()) errors.push(label + ": case " + (ci + 1) + " needs an expected output.");
            // Echo-collision guard: the emulator's stdin echo is stripped before
            // comparing, so a case whose expected output equals its input
            // cannot be graded reliably (the strip removes both).
            if (String(c.output || "").trim() === String(c.input || "").trim())
              errors.push(label + ": case " + (ci + 1) + " expected output equals its input — the emulator echoes stdin and the judge strips it, so that case cannot be graded reliably; change the input or expected output.");
          });
        } else if (question.gradingKind === "completion") {
          if (!String(question.expectedOutput || "").trim()) errors.push(label + ": expected output is required.");
        }
      }
    });
    return errors;
  }

  function parseDueTimestampFromInput(value) {
    var raw = String(value || "").trim();
    if (!raw) return null;
    var date = new Date(raw);
    if (isNaN(date.getTime())) return null;
    return date.toISOString();
  }

  function showError(message) {
    try {
      if (typeof window.showQuizInfo === "function") window.showQuizInfo("Something went wrong", String(message));
      else window.alert(message);
    } catch (e) { /* ignore */ }
  }

  function getDeadlineRawValue() {
    var dueEl = document.getElementById("publishDueAtInput");
    return dueEl ? String(dueEl.value || "").trim() : "";
  }

  function validateDeadline(errors) {
    var raw = getDeadlineRawValue();
    if (!raw) return; // deadline is optional

    var dueMs = new Date(raw).getTime();
    if (isNaN(dueMs)) {
      errors.push("Deadline: please enter a valid date and time.");
      return;
    }
    var nowMs = Date.now();
    if (dueMs <= nowMs) {
      errors.push("Deadline must be in the future.");
    } else if (dueMs > nowMs + DEADLINE_MAX_DAYS * DAY_MS) {
      errors.push("Deadline cannot be more than 1 year (" + DEADLINE_MAX_DAYS + " days) ahead.");
    }
  }

  function applyDeadlineInputBounds() {
    var dueEl = document.getElementById("publishDueAtInput");
    if (!dueEl) return;
    var now = new Date();
    dueEl.min = toDateTimeLocalValue(now);
    dueEl.max = toDateTimeLocalValue(new Date(now.getTime() + DEADLINE_MAX_DAYS * DAY_MS));
  }

  function formatDeadlineLabel(raw) {
    var date = new Date(raw);
    if (isNaN(date.getTime())) return "";
    try {
      return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    } catch (e) {
      return date.toLocaleString();
    }
  }

  function closeConfirmModal() {
    if (confirmModalState.busy) return; // a save is in flight; wait for it to finish
    var modal = document.getElementById("quizConfirmModal");
    if (modal) modal.classList.add("hidden");
    confirmModalState.open = false;
    confirmModalState.onConfirm = null;
  }

  function openConfirmModal(options) {
    var modal = document.getElementById("quizConfirmModal");
    var titleEl = document.getElementById("quizConfirmTitle");
    var bodyEl = document.getElementById("quizConfirmBody");
    var okBtn = document.getElementById("quizConfirmOkBtn");
    var cancelBtn = document.getElementById("quizConfirmCancelBtn");
    if (!modal || !titleEl || !bodyEl || !okBtn || confirmModalState.open) return;
    if (cancelBtn) cancelBtn.style.display = "";

    confirmModalState.open = true;
    confirmModalState.onConfirm = options.onConfirm || null;

    titleEl.textContent = options.title || "Are you sure?";
    bodyEl.textContent = options.body || "";
    okBtn.disabled = false;
    okBtn.innerHTML = options.confirmText || "Confirm";
    okBtn.style.background = options.confirmBackground || "";

    modal.classList.remove("hidden");
    okBtn.focus();
  }

  function setConfirmBusy(status) {
    confirmModalState.busy = true;
    var okBtn = document.getElementById("quizConfirmOkBtn");
    if (okBtn) {
      okBtn.disabled = true;
      okBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> ' +
        (status === "published" ? "Publishing..." : "Saving...");
    }
  }

  function setFeedback(message, isError) {
    // Everything surfaces as the shared top-middle notification, so popups on
    // this page match the rest of the builder. The styled dialog stays as the
    // fallback when that module is not loaded.
    if (window.AssemblyLabNotify) {
      window.AssemblyLabNotify.show(message || "", { error: !!isError });
    } else if (isError && message) {
      try {
        if (typeof window.showQuizInfo === "function") window.showQuizInfo("Something went wrong", String(message));
      } catch (e) { /* ignore */ }
    }
    try {
      var el = document.getElementById("builderFeedback");
      if (el) {
        el.textContent = "";
        el.style.color = "";
      }
    } catch (e) { /* ignore */ }
  }

  function setButtonsDisabled(disabled) {
    try {
      var saveBtn = document.getElementById("saveDraftQuizBtn");
      var publishBtn = document.getElementById("publishQuizBtn");
      if (saveBtn) saveBtn.disabled = disabled;
      if (publishBtn) publishBtn.disabled = disabled;
    } catch (e) { /* ignore */ }
  }

  // 0 = unlimited. Anything unrecognised falls back to 1 attempt, matching
  // the student gate and the database helper.
  function normalizeAttemptsAllowedInput(value) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return 1;
    n = Math.floor(n);
    return [0, 1, 2, 3].indexOf(n) !== -1 ? n : 1;
  }

  function buildPayload(status) {
    var titleEl = document.getElementById("quizTitleInput");
    var descEl = document.getElementById("quizDescriptionInput");
    var typeEl = document.getElementById("quizTypeInput");
    var diffEl = document.getElementById("quizDifficultyInput");
    var durEl = document.getElementById("quizDurationInput");
    var dueEl = document.getElementById("publishDueAtInput");
    var attemptsEl = document.getElementById("quizAttemptsInput");

    var title = String(titleEl ? titleEl.value : "").trim() || "Untitled Quiz";
    var description = String(descEl ? descEl.value : "").trim();
    var quizType = String(typeEl ? typeEl.value : "").trim() || "General";
    var difficulty = String(diffEl ? diffEl.value : "").trim() || "medium";
    var durationMinutes = Math.max(1, Math.min(300, Number(durEl ? durEl.value : 60) || 60));
    var dueAt = parseDueTimestampFromInput(dueEl ? dueEl.value : "");

    // No share code: quizzes reach students through their section assignment,
    // so publishing no longer mints a code or a join link.
    var payload = {
      title: title,
      description: description,
      type: quizType,
      difficulty: difficulty,
      durationMinutes: durationMinutes,
      status: status,
      // Include both snake_case and camelCase for compatibility
      created_by: state.user.uid,
      createdBy: state.user.uid,
      createdByEmail: state.user.email || "",
      createdByName: state.userDisplayName || "",
      questions: normalizeQuestionsForSave(),
      generated_via: "manual",
      dueAt: dueAt,
      publishDueAt: String(dueEl ? dueEl.value : "").trim(),
      // 0 = unlimited, otherwise the number of attempts a student gets.
      // Mirrored by migration 030's quiz_attempts_allowed() helper, which the
      // quiz_attempts insert trigger enforces server-side.
      settings: Object.assign({}, state.editSettings || {}, {
        attemptsAllowed: normalizeAttemptsAllowedInput(attemptsEl ? attemptsEl.value : "")
      }),
      updatedAt: new Date().toISOString()
    };

    if (!state.editQuizId) {
      payload.createdAt = new Date().toISOString();
      try {
        var src = sessionStorage.getItem('al_generated_source');
        if (src) { payload.source_series_id = src; payload.generated_via = 'reuse'; sessionStorage.removeItem('al_generated_source'); }
        else if (new URLSearchParams(window.location.search).get('fromLesson')) payload.generated_via = 'reuse';
      } catch (e) {}
    }

    return payload;
  }

  async function saveQuiz(status) {
    var errors = validateQuizForSave();
    if (errors.length) {
      setFeedback("Please fix validation errors before saving:\n\n" + errors.join("\n"), true);
      closeConfirmModal();
      return;
    }
    if (state.editQuizId) {
      try {
        var cur = await window.supabase.from("quizzes").select("id,status").eq("id", state.editQuizId).maybeSingle();
        if (cur && cur.data && String(cur.data.status || "").toLowerCase() === "archived") {
          setFeedback("Restore this quiz before editing.", true);
          closeConfirmModal();
          setButtonsDisabled(false);
          return;
        }
      } catch (e) {}
    }

    // A save must never un-publish a quiz that is already live. The class
    // assignment points at this row, so a plain Save used to demote it to draft,
    // leaving the class showing the previous version (or locked) while re-posting
    // looked like the only fix and was refused as already posted. Only the
    // library's explicit Unpublish demotes a live quiz.
    var keepsPublished = status === "published" || (!!state.editQuizId && currentQuizStatus === "published");
    var effectiveStatus = keepsPublished ? "published" : "draft";

    setButtonsDisabled(true);
    setConfirmBusy(status);
    var payload = buildPayload(effectiveStatus);
    currentQuizStatus = effectiveStatus;

    try {
      var quizId = state.editQuizId;

      if (state.editQuizId) {
        var { error: updateError } = await window.supabase
          .from("quizzes")
          .update(payload)
          .eq("id", state.editQuizId);

        if (updateError) throw updateError;
      } else {
        var { data: newQuiz, error: insertError } = await window.supabase
          .from("quizzes")
          .insert(payload)
          .select("id")
          .single();

        if (insertError) throw insertError;
        quizId = newQuiz.id;
      }

      if (status === "published") {
        try {
          sessionStorage.setItem("teacherQuizPublishNotice", "Quiz published. It is now available to your classes.");
        } catch (e) { /* ignore */ }
      } else if (effectiveStatus === "published") {
        // Saving a quiz that is already live keeps it live. Reporting "Draft
        // saved" made the Save button look like it had demoted a published quiz.
        try {
          sessionStorage.setItem("teacherQuizPublishNotice", "Changes saved. Your classes now see the update.");
        } catch (e) { /* ignore */ }
      } else {
        try {
          sessionStorage.setItem("teacherQuizDraftNotice", "Draft saved successfully.");
        } catch (e) { /* ignore */ }
      }
      // Publishing asks where it should go and assigns it directly, so the
      // teacher never has to walk over to the Sections page and re-find it.
      // Every outcome is stashed for the quiz library: this flow navigates away
      // immediately, and setFeedback() surfaces messages only as the top-middle
      // toast, so a toast raised here would be gone before the teacher could read
      // whether the posting succeeded — or why it did not.
      if (status === "published") {
        var classIds = null;
        try {
          if (window.AssemblyLabAssignModal && quizId) {
            classIds = await window.AssemblyLabAssignModal.pickClasses({
              uid: state.user.uid,
              title: "Assign this quiz",
              subtitle: 'Choose the classes that should receive "' + (payload.title || "this quiz") + '".'
            });
          }
        } catch (e) { classIds = null; }
        if (classIds && classIds.length) {
          var failures = 0;
          var posted = 0, updated = 0, unchanged = 0;
          var firstAssignError = "";
          for (var ci = 0; ci < classIds.length; ci += 1) {
            try {
              if (!window.AssemblyLabSections || typeof window.AssemblyLabSections.assignQuiz !== "function") {
                throw new Error("Assign helper unavailable.");
              }
              // Shared posting path: it owns the posted | updated | unchanged
              // decision and the content-revision comparison (migration 042), so
              // a changed quiz is updated in place instead of refused.
              var res = await window.AssemblyLabSections.assignQuiz(classIds[ci], state.user.uid, quizId);
              if (res && res.status === "updated") updated += 1;
              else if (res && res.status === "unchanged") unchanged += 1;
              else posted += 1;
            } catch (e) {
              failures += 1;
              // Keep the reason: "some failed" alone gave the teacher nothing to act on.
              if (!firstAssignError) firstAssignError = (e && e.message) ? String(e.message) : "";
            }
          }
          var assignedCount = classIds.length - failures;
          var outcome;
          if (failures) {
            outcome = {
              message: assignedCount === 0
                ? ("Could not assign to " + classIds.length + " class" + (classIds.length === 1 ? "" : "es") + ": " + (firstAssignError || "the assignment was rejected."))
                : ("Assigned to " + assignedCount + " of " + classIds.length + " classes. " + (firstAssignError || "The rest failed.")),
              error: true
            };
            setFeedback(outcome.message, true);
          } else if (!posted && !updated && unchanged) {
            // Already live and the copy has not changed: nothing to do, nothing sent.
            outcome = { message: "Already posted to this class, and nothing changed since.", error: false };
            setFeedback(outcome.message, false);
          } else if (updated || unchanged) {
            var bits = [];
            if (posted) bits.push("assigned to " + posted + " class" + (posted === 1 ? "" : "es"));
            if (updated) bits.push("updated in " + updated + " class" + (updated === 1 ? "" : "es"));
            if (unchanged) bits.push(unchanged + " already posted");
            outcome = { message: bits.join("; ") + ".", error: false };
            if (window.AssemblyLabNotify) window.AssemblyLabNotify.show(outcome.message);
          } else {
            outcome = { message: "Assigned to " + classIds.length + " class" + (classIds.length === 1 ? "" : "es") + ".", error: false };
            if (window.AssemblyLabNotify) window.AssemblyLabNotify.show(outcome.message);
          }
          try { sessionStorage.setItem("al_assign_feedback", JSON.stringify(outcome)); } catch (e) { /* ignore */ }
        }
      }

      // Editing an already-published quiz must refresh the copies already posted
      // to classes. A plain Save only rewrote the quizzes row, so the class page
      // kept the old "updated" date (and the stale-copy chip) even though students
      // already saw the new settings. Re-post each class that holds this quiz;
      // postWork reports "unchanged" for an identical copy, so a no-op save sends
      // no notification and moves no date.
      if (effectiveStatus === "published" && quizId) {
        try {
          var { data: assignedRows } = await window.supabase
            .from("quiz_assignments")
            .select("class_id")
            .eq("quiz_id", quizId);
          var assignedClassIds = [];
          (assignedRows || []).forEach(function (row) {
            if (row && row.class_id && assignedClassIds.indexOf(row.class_id) === -1) assignedClassIds.push(row.class_id);
          });
          for (var ai = 0; ai < assignedClassIds.length; ai += 1) {
            try {
              await window.AssemblyLabSections.postWork({
                classId: assignedClassIds[ai],
                uid: state.user.uid,
                kind: "quiz",
                id: quizId
              });
            } catch (e) { /* one class failing must not block the save */ }
          }
        } catch (e) { /* auto-sync is best-effort */ }
      }

      // Land on the tab that matches what was just saved, so the teacher sees
      // the quiz they were working on rather than the default tab.
      try {
        sessionStorage.setItem("al_quiz_tab", effectiveStatus === "published" ? "ongoing" : "draft");
      } catch (e) { /* ignore */ }
      // The working copy is safely stored now: drop the recovery draft and let
      // the navigation through without the unsaved-changes guard firing.
      if (typeof window.clearQuizDraft === "function") window.clearQuizDraft();
      window.__quizNavigatingAway = true;
      // Version-stamped so the library HTML is fetched fresh: a cached copy would
      // not carry the note reader and would swallow the outcome message.
      window.location.href = "teacherQuiz.html?v=20260923d";
    } catch (error) {
      console.error("Unable to save quiz:", error);
      // Show the actual error message from Supabase for debugging
      var errorMsg = "Unable to save quiz right now.";
      if (error && error.message) {
        errorMsg += "\n\nError: " + error.message;
      }
      if (error && error.details) {
        errorMsg += "\nDetails: " + error.details;
      }
      if (error && error.hint) {
        errorMsg += "\nHint: " + error.hint;
      }
      if (error && error.code) {
        errorMsg += "\nCode: " + error.code;
      }
      confirmModalState.busy = false;
      closeConfirmModal();
      setFeedback(errorMsg, true);
    } finally {
      confirmModalState.busy = false;
      setButtonsDisabled(false);
    }
  }

  function requestSaveQuiz(status) {
    if (confirmModalState.open) return;

    var errors = validateQuizForSave();
    if (errors.length) {
      setFeedback("Please fix validation errors before saving:\n\n" + errors.join("\n"), true);
      return;
    }

    if (status === "published") {
      var rawDeadline = getDeadlineRawValue();
      var body = "Students will be able to view and take this quiz immediately.";
      if (rawDeadline) {
        body += " Deadline: " + formatDeadlineLabel(rawDeadline) + ".";
      }
      openConfirmModal({
        title: "Publish this quiz?",
        body: body,
        confirmText: '<i class="fa-solid fa-paper-plane"></i> Publish Quiz',
        confirmBackground: "#2563eb",
        onConfirm: function () { saveQuiz("published"); }
      });
    } else {
      openConfirmModal({
        title: "Save as draft?",
        body: "Your quiz will be saved as a draft and you will be taken back to Quiz Home. You can publish it anytime from there.",
        confirmText: "Save Draft",
        onConfirm: function () { saveQuiz("draft"); }
      });
    }
  }

  function toDateTimeLocalValue(value) {
    if (!value) return "";
    var date = null;
    if (typeof value === "string") {
      var parsed = new Date(value);
      date = isNaN(parsed.getTime()) ? null : parsed;
    } else if (value instanceof Date) {
      date = value;
    } else if (typeof value === "number") {
      date = new Date(value);
    }
    if (!date || isNaN(date.getTime())) return "";
    var year = date.getFullYear();
    var month = String(date.getMonth() + 1).padStart(2, "0");
    var day = String(date.getDate()).padStart(2, "0");
    var hours = String(date.getHours()).padStart(2, "0");
    var minutes = String(date.getMinutes()).padStart(2, "0");
    return year + "-" + month + "-" + day + "T" + hours + ":" + minutes;
  }

  async function loadQuizForEdit(quizId) {
    var { data: data, error } = await window.supabase
      .from("quizzes")
      .select("*")
      .eq("id", quizId)
      .single();

    if (error || !data) throw new Error("Quiz not found for editing.");
    if (String(data.createdBy || "") !== String(state.user.uid)) throw new Error("You can only edit quizzes created by your account.");

    state.editQuizId = data.id;
    // Kept so unrelated settings keys survive a save (see buildPayload).
    state.editSettings = (data.settings && typeof data.settings === "object") ? data.settings : {};

    // Populate title
    var titleEl = document.getElementById("quizTitleInput");
    if (titleEl) titleEl.value = String(data.title || "");

    // Reflect loaded status on the header chip (create = Draft).
    var statusChip = document.getElementById("quizStatusChip");
    if (statusChip) {
      var isPub = String(data.status || "").toLowerCase() === "published";
      currentQuizStatus = isPub ? "published" : "draft";
      statusChip.textContent = isPub ? "Published" : "Draft";
      statusChip.classList.toggle("published", isPub);
      statusChip.classList.toggle("draft", !isPub);
    }

    // Populate hidden standard fields
    var descEl = document.getElementById("quizDescriptionInput");
    var typeEl = document.getElementById("quizTypeInput");
    var diffEl = document.getElementById("quizDifficultyInput");
    var durEl = document.getElementById("quizDurationInput");
    var dueEl = document.getElementById("publishDueAtInput");
    var attemptsEl = document.getElementById("quizAttemptsInput");

    if (descEl) descEl.value = String(data.description || "");
    if (typeEl) typeEl.value = String(data.type || "General");
    if (diffEl) diffEl.value = String(data.difficulty || "medium");
    if (durEl) durEl.value = String(Math.max(1, Math.min(300, Number(data.durationMinutes || 60) || 60)));
    if (attemptsEl) {
      attemptsEl.value = String(normalizeAttemptsAllowedInput(
        data.settings && typeof data.settings === "object" ? data.settings.attemptsAllowed : null
      ));
    }
    if (dueEl) dueEl.value = toDateTimeLocalValue(data.dueAt || data.publishDueAt || "");

    // Convert stored questions to builder format and push into the inline script's array
    var rawQuestions = Array.isArray(data.questions) ? data.questions : [];
    var builderQuestions = rawQuestions.map(builderItemFromStored);

    // Populate inline script's questions array and re-render. The inline
    // builder script initializes window.teacherQuizQuestions on DOMContentLoaded;
    // if auth resolved faster than that, defer until the array exists.
    applyBuilderQuestions(builderQuestions);
  }

  function applyBuilderQuestions(builderQuestions, attempt) {
    attempt = attempt || 0;
    if (Array.isArray(window.teacherQuizQuestions)) {
      // Restored unsaved items are newer than this database copy, so they win.
      // The baseline still moves to the database state, which keeps the
      // "unsaved changes" guard honest.
      if (typeof window.__quizMarkBaseline === "function") window.__quizMarkBaseline();
      if (window.__quizDraftRestored) {
        if (typeof window.renderBuilderQuestions === "function") window.renderBuilderQuestions();
        return;
      }
      window.teacherQuizQuestions.length = 0;
      builderQuestions.forEach(function (q) { window.teacherQuizQuestions.push(q); });
      if (typeof window.renderBuilderQuestions === "function") {
        window.renderBuilderQuestions();
      }
      if (typeof window.__quizMarkBaseline === "function") window.__quizMarkBaseline();
      return;
    }
    // The inline builder script initializes the array inside its own
    // DOMContentLoaded handler; retry until it has run (bounded).
    if (attempt >= 50) return;
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        applyBuilderQuestions(builderQuestions, attempt + 1);
      }, { once: true });
    } else {
      setTimeout(function () { applyBuilderQuestions(builderQuestions, attempt + 1); }, 50);
    }
  }

  function attachEvents() {
    var saveBtn = document.getElementById("saveDraftQuizBtn");
    var publishBtn = document.getElementById("publishQuizBtn");

    if (saveBtn) {
      saveBtn.addEventListener("click", function () { requestSaveQuiz("draft"); });
    }
    if (publishBtn) {
      publishBtn.addEventListener("click", function () { requestSaveQuiz("published"); });
    }

    var confirmModal = document.getElementById("quizConfirmModal");
    var cancelBtn = document.getElementById("quizConfirmCancelBtn");
    var okBtn = document.getElementById("quizConfirmOkBtn");

    if (confirmModal) {
      confirmModal.addEventListener("click", function (event) {
        if (event.target === confirmModal) closeConfirmModal();
      });
    }
    if (cancelBtn) {
      cancelBtn.addEventListener("click", closeConfirmModal);
    }
    if (okBtn) {
      okBtn.addEventListener("click", function () {
        var action = confirmModalState.onConfirm;
        if (typeof action === "function") action();
      });
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && confirmModalState.open) {
        closeConfirmModal();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "s") {
        event.preventDefault();
        requestSaveQuiz("draft");
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        requestSaveQuiz("published");
      }
    });

    applyDeadlineInputBounds();
  }

  async function initializeForProfessor(user) {
    state.user = user;

    var { data: userData, error: userError } = await window.supabase
      .from("user_profiles")
      .select("*")
      .eq("id", state.user.uid)
      .single();

    if (userError || !userData) throw new Error("User profile not found.");

    var role = String(userData.role || "student").toLowerCase();
    if (role !== "teacher" && role !== "professor" && role !== "guest") {
      window.location.href = role === "student" ? "student-home.html" : "/";
      return;
    }

    state.userDisplayName = userData.firstname
      ? (userData.firstname + " " + (userData.lastname || "")).trim()
      : (user.displayName || "").trim() || String(user.email || "").split("@")[0];

    attachEvents();

    var quizId = parseEditQuizId();
    if (quizId) {
      await loadQuizForEdit(quizId);
    }
  }

  (async function initializeWithSupabase() {
    try {
      var supabaseClient = window.supabase;
      if (!supabaseClient) {
        console.error("Teacher quiz create: supabase client not found");
        setFeedback("Authentication not available. Please refresh.", true);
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
        console.error("Teacher quiz create initialize error:", error);
        setFeedback(error.message || "Unable to initialize quiz builder.", true);
      });
    } catch (err) {
      console.error("Teacher quiz create supabase init error:", err);
      setFeedback("Unable to initialize quiz builder.", true);
    }
  })();
})();