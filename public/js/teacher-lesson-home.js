(function () {
  const elements = {
    createLessonBtn: document.getElementById("createLessonBtn"),
    totalLessonCount: document.getElementById("totalLessonCount"),
    draftLessonCount: document.getElementById("draftLessonCount"),
    publishedLessonCount: document.getElementById("publishedLessonCount"),
    publicLessonCount: document.getElementById("publicLessonCount"),
    draftLessonList: document.getElementById("draftLessonList"),
    publishedLessonList: document.getElementById("publishedLessonList"),
    allLessonList: document.getElementById("allLessonList"),
    pendingProgressList: document.getElementById("pendingProgressList"),
    homeActionFeedback: document.getElementById("homeActionFeedback")
  };

  const state = {
    user: null,
    lessons: [],
    pendingProgress: []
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

  function setActionFeedback(message, tone) {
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

  function renderCards(container, items, emptyText, iconClass) {
    if (!container) return;

    if (!items.length) {
      container.innerHTML = ""
        + "<div class='empty-illustration'>"
        + "<i class='" + (iconClass || "fa-regular fa-folder-open") + "' aria-hidden='true'></i>"
        + "<p class='status-note'>" + escapeHtml(emptyText) + "</p>"
        + "</div>";
      return;
    }

    container.innerHTML = items.map(function (item) {
      const status = String(item.status || "draft");
      const updatedAt = item.updated_at ? formatDate(item.updated_at) : "No updates yet";
      const sectionCount = Array.isArray(item.lesson_content) ? item.lesson_content.length : 0;
      const shareCode = String(item.share_code || "").trim();
      const isLesson = item.id && !item.attemptId;
      return ""
        + "<article class='lesson-home-item'>"
        + "<h4>" + escapeHtml(item.title || "Untitled Lesson") + "</h4>"
        + (isLesson
          ? "<p>Status: " + escapeHtml(status) + "</p>"
          + "<p>Sections: " + sectionCount + " • Updated: " + escapeHtml(updatedAt) + "</p>"
          + "<p>" + (shareCode ? ("Code: " + escapeHtml(shareCode)) : "No code generated") + "</p>"
          : "<p>Student: " + escapeHtml(item.studentName || item.userEmail || "Unknown") + "</p>"
          + "<p>Lesson: " + escapeHtml(item.lessonTitle || "Unknown Lesson") + "</p>"
          + "<p>Submitted: " + escapeHtml(formatDate(item.submittedAt)) + "</p>")
        + "<div style='margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;'>"
        + "<button class='ghost-btn" + (isLesson ? " lesson-edit-btn" : " progress-review-btn") + "' data-id='" + escapeHtml(item.id) + "'>" + (isLesson ? "Edit" : "Review") + "</button>"
        + (shareCode ? "<button class='ghost-btn lesson-copy-btn' data-code='" + escapeHtml(shareCode) + "'>Copy Code</button>" : "")
        + "</div>"
        + "</article>";
    }).join("");

    container.querySelectorAll(".lesson-edit-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const lessonId = button.getAttribute("data-id") || "";
        window.location.href = "teacherLesson-create.html?lessonId=" + encodeURIComponent(lessonId);
      });
    });

    container.querySelectorAll(".lesson-copy-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const code = String(button.getAttribute("data-code") || "").trim();
        if (!code) return;
        navigator.clipboard.writeText(code).then(function () {
          setActionFeedback("Lesson code copied: " + code, "success");
        }).catch(function () {
          setActionFeedback("Unable to copy code automatically. Code: " + code, "error");
        });
      });
    });

    container.querySelectorAll(".progress-review-btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const attemptId = button.getAttribute("data-id") || "";
        window.location.href = "teacherLesson-progress.html?attemptId=" + encodeURIComponent(attemptId);
      });
    });
  }

  function renderLessonHome() {
    const all = state.lessons.slice();
    const drafts = all.filter(function (lesson) { return String(lesson.status || "draft") === "draft"; });
    const published = all.filter(function (lesson) { return String(lesson.status || "") === "published"; });
    if (elements.totalLessonCount) elements.totalLessonCount.textContent = String(all.length);
    if (elements.draftLessonCount) elements.draftLessonCount.textContent = String(drafts.length);
    if (elements.publishedLessonCount) elements.publishedLessonCount.textContent = String(published.length);
    if (elements.publicLessonCount) elements.publicLessonCount.textContent = String(published.length);

    renderCards(elements.draftLessonList, drafts, "No draft lessons yet.", "fa-regular fa-file-edit");
    renderCards(elements.publishedLessonList, published, "No published lessons yet.", "fa-solid fa-rocket");
    renderCards(elements.allLessonList, all, "No lessons yet. Create your first lesson.", "fa-solid fa-chalkboard-user");

    // Render pending progress
    if (elements.pendingProgressList) {
      renderCards(elements.pendingProgressList, state.pendingProgress, "No pending student progress to review.", "fa-regular fa-circle-check");
    }
  }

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
      if (elements.allLessonList) {
        elements.allLessonList.innerHTML = "<div class='empty-illustration'><i class='fa-solid fa-triangle-exclamation'></i><p class='status-note'>User profile not found.</p></div>";
      }
      return;
    }

    const role = String(userData.role || "student").toLowerCase();
    if (role !== "teacher" && role !== "professor") {
      window.location.href = role === "student" ? "student-dashboard.html" : "landingPage.html";
      return;
    }

    if (elements.createLessonBtn) {
      elements.createLessonBtn.addEventListener("click", function () {
        window.location.href = "teacherLesson-create.html";
      });
    }

    await loadLessons();
    await loadPendingProgress();
    renderLessonHome();
  }

  (async function initializeWithSupabase() {
    try {
      const supabaseClient = window.supabase;
      if (!supabaseClient) {
        console.error("Teacher lesson home: supabase client not found");
        if (elements.allLessonList) {
          elements.allLessonList.innerHTML = "<div class='empty-illustration'><i class='fa-solid fa-triangle-exclamation'></i><p class='status-note'>Authentication not available. Please refresh.</p></div>";
        }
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
        if (elements.allLessonList) {
          elements.allLessonList.innerHTML = "<div class='empty-illustration'><i class='fa-solid fa-triangle-exclamation'></i><p class='status-note'>Unable to load lessons right now.</p></div>";
        }
      });
    } catch (err) {
      console.error("Teacher lesson home supabase init error:", err);
      if (elements.allLessonList) {
        elements.allLessonList.innerHTML = "<div class='empty-illustration'><i class='fa-solid fa-triangle-exclamation'></i><p class='status-note'>Unable to load lessons right now.</p></div>";
      }
    }
  })();
})();