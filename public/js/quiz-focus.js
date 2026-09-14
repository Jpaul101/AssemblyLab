(function () {
  // Minimal focus-mode script. Relies on window.StudentQuiz (exposed by student-quiz.js)
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code") || params.get("joinCode");
  const invite = params.get("invite") || params.get("link");
  const quizId = params.get("quiz") || params.get("quizId");
  const durationParam = parseInt(params.get("duration"), 10); // minutes
  const violationThreshold = parseInt(params.get("threshold"), 10) || 3;
  const defaultMinutes = 60;

  const overlay = document.getElementById("focusOverlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayMessage = document.getElementById("overlayMessage");
  const overlayContinue = document.getElementById("overlayContinue");
  const timerEl = document.getElementById("focusTimer");
  const subtitle = document.getElementById("focusSubtitle");
  const leaveBtn = document.getElementById("focusLeaveBtn");
  const focusConfirmModal = document.getElementById("focusConfirmModal");
  const focusConfirmTitle = document.getElementById("focusConfirmTitle");
  const focusConfirmBody = document.getElementById("focusConfirmBody");
  const focusConfirmOk = document.getElementById("focusConfirmOkBtn");
  const focusConfirmCancel = document.getElementById("focusConfirmCancelBtn");
  let focusConfirmMode = null;
  let focusConfirmAction = null;
  function closeFocusConfirm() {
    if (focusConfirmModal) focusConfirmModal.classList.add("hidden");
    if (focusConfirmCancel) focusConfirmCancel.style.display = "";
    focusConfirmMode = null;
    focusConfirmAction = null;
  }
  function openFocusConfirm(opts) {
    if (!focusConfirmModal || !focusConfirmTitle || !focusConfirmBody || !focusConfirmOk) return false;
    focusConfirmMode = opts.mode === "confirm" ? "confirm" : "info";
    focusConfirmAction = typeof opts.onConfirm === "function" ? opts.onConfirm : null;
    focusConfirmTitle.textContent = opts.title || (focusConfirmMode === "confirm" ? "Are you sure?" : "Notice");
    focusConfirmBody.textContent = opts.body || "";
    focusConfirmOk.textContent = opts.confirmText || (focusConfirmMode === "confirm" ? "Confirm" : "OK");
    if (focusConfirmCancel) focusConfirmCancel.style.display = focusConfirmMode === "confirm" ? "" : "none";
    focusConfirmModal.classList.remove("hidden");
    try { focusConfirmOk.focus(); } catch (e) {}
    return true;
  }
  function showFocusInfo(title, body) {
    if (!openFocusConfirm({ mode: "info", title: title, body: body, confirmText: "OK" })) {
      try { window.alert(String(title ? title + ". " : "") + String(body || "")); } catch (e) {}
    }
  }
  if (focusConfirmOk) focusConfirmOk.addEventListener("click", function () {
    if (focusConfirmMode === "confirm") {
      const action = focusConfirmAction;
      closeFocusConfirm();
      if (typeof action === "function") action();
    } else if (focusConfirmMode === "info") {
      closeFocusConfirm();
    }
  });
  if (focusConfirmCancel) focusConfirmCancel.addEventListener("click", function () { if (focusConfirmMode) closeFocusConfirm(); });
  if (focusConfirmModal) focusConfirmModal.addEventListener("click", function (e) { if (e.target === focusConfirmModal && focusConfirmMode) closeFocusConfirm(); });
  document.addEventListener("keydown", function (e) {
    if ((e.key === "Escape" || e.key === "Esc") && focusConfirmMode) closeFocusConfirm();
  });

  let totalMs = (Number.isFinite(durationParam) && durationParam > 0 ? durationParam : defaultMinutes) * 60 * 1000;
  let endAt = null;
  let timerInterval = null;
  let violationCount = 0;
  let violations = [];
  let userId = null;
  let quizKey = null;

  function formatTime(ms) {
    if (ms <= 0) return "00:00:00";
    const s = Math.floor(ms / 1000);
    const hh = String(Math.floor(s / 3600)).padStart(2, "0");
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
    const ss = String(s % 60).padStart(2, "0");
    return hh + ":" + mm + ":" + ss;
  }

  function startTimer(minutes) {
    totalMs = minutes * 60 * 1000;
    endAt = Date.now() + totalMs;
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = setInterval(function () {
      const remaining = endAt - Date.now();
      if (timerEl) timerEl.textContent = formatTime(remaining);
      if (remaining <= 0) {
        clearInterval(timerInterval);
        if (timerEl) timerEl.textContent = "00:00:00";
        // Auto-submit
        tryAutoSubmit("Time expired");
      }
    }, 500);
  }

  function showOverlay(title, msg) {
    if (overlayTitle) overlayTitle.textContent = title || "Warning";
    if (overlayMessage) overlayMessage.textContent = msg || "Attention recorded.";
    if (overlay && overlay.classList) overlay.classList.remove("hidden");
  }

  function hideOverlay() {
    if (overlay && overlay.classList) overlay.classList.add("hidden");
  }

  function recordViolation(reason) {
    violationCount += 1;
    const entry = { when: Date.now(), reason: String(reason || "unknown") };
    violations.push(entry);
    try {
      const key = "focusViolations_" + (userId || "anon") + "_" + (quizKey || "global");
      const existing = JSON.parse(localStorage.getItem(key) || "[]");
      existing.push(entry);
      localStorage.setItem(key, JSON.stringify(existing));
    } catch (e) {
      // ignore
    }

    showOverlay("Focus mode: Tab change detected", "You switched away from the quiz. Violation #" + violationCount + ". This has been recorded.");

    if (violationCount >= violationThreshold) {
      showOverlay("Multiple violations","Multiple tab switches detected. Quiz will be submitted automatically.");
      setTimeout(function () {
        tryAutoSubmit("Too many violations");
      }, 1500);
    }
  }

  function tryAutoSubmit(reason) {
    try {
      if (window.StudentQuiz && typeof window.StudentQuiz.submit === "function") {
        window.StudentQuiz.saveDraft && window.StudentQuiz.saveDraft();
        window.StudentQuiz.submit();
      } else {
        console.warn("StudentQuiz.submit not available to auto-submit.");
      }
    } catch (e) {
      console.error("Auto-submit failed:", e);
    }
  }

  function attachAntiCheat() {
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        recordViolation("visibilitychange");
      }
    });

    window.addEventListener("blur", function () {
      // sometimes blur fires when interacting with devtools; count it
      recordViolation("window.blur");
    });

    // prevent context menu and certain shortcuts
    document.addEventListener("contextmenu", function (e) { e.preventDefault(); recordViolation("contextmenu"); });

    window.addEventListener("keydown", function (e) {
      // block common navigation/devtools keys
      if (e.key === "F12" || (e.ctrlKey && e.shiftKey && e.key === "I") || (e.ctrlKey && e.key === "w") || (e.ctrlKey && e.key === "r") || e.key === "F5") {
        e.preventDefault();
        recordViolation("blocked-key:" + e.key);
      }
    });

    if (overlayContinue && overlayContinue.addEventListener) {
      overlayContinue.addEventListener("click", function () { hideOverlay(); });
    }

    if (leaveBtn && leaveBtn.addEventListener) {
      leaveBtn.addEventListener("click", function () {
        openFocusConfirm({
          mode: "confirm",
          title: "Leave focus mode?",
          body: "Your current attempt will be saved.",
          confirmText: "Leave",
          onConfirm: function () {
            try { window.StudentQuiz && window.StudentQuiz.leaveQuiz && window.StudentQuiz.leaveQuiz(); } catch (e) {}
            window.location.href = "student-home.html";
          }
        });
      });
    }
  }

  function waitForQuizState(timeoutMs) {
    const start = Date.now();
    return new Promise(function (resolve, reject) {
      (function poll() {
        const api = window.StudentQuiz;
        if (api && api.getState) {
          const s = api.getState();
          if (s && s.currentQuiz) {
            resolve(s);
            return;
          }
        }
        if (Date.now() - start > (timeoutMs || 10000)) {
          reject(new Error("Timed out waiting for quiz state"));
          return;
        }
        setTimeout(poll, 200);
      })();
    });
  }

  function initOnceAuthenticated() {
    // we want to join then start timer and anti-cheat
    const api = window.StudentQuiz;
    if (!api) {
      console.error("StudentQuiz API not available");
      return;
    }

    // attempt join preference: code > invite > quizId
    const joinPromise = (async function () {
      if (code) {
        if (subtitle) {
          subtitle.textContent = "Joined by code: " + code;
        } else {
          console.warn("focusSubtitle element not found to show join status");
        }
        await api.joinUsingCode(code);
        return;
      }
      if (invite) {
        if (subtitle) {
          subtitle.textContent = "Joined by invite";
        }
        await api.joinUsingLink(invite);
        return;
      }
      if (quizId) {
        // construct a simple query-style link that joinUsingLink can parse
        const fake = window.location.origin + window.location.pathname + "?quiz=" + encodeURIComponent(quizId);
        if (subtitle) subtitle.textContent = "Joined quiz id: " + quizId;
        await api.joinUsingLink(fake);
        return;
      }
      throw new Error("No join parameter provided (code/invite/quiz)");
    })();

    joinPromise.then(function () {
      waitForQuizState(10000).then(function (s) {
        userId = (s.user && s.user.uid) || (s.userData && s.userData.uid) || null;
        quizKey = (s.currentQuiz && s.currentQuiz.id) || "unknown";
        // duration from URL param or default
        const minutes = Number.isFinite(durationParam) && durationParam > 0 ? durationParam : defaultMinutes;
        startTimer(minutes);
        attachAntiCheat();
      }).catch(function (err) {
        console.error("Could not initialize focus-mode after join:", err);
        showFocusInfo("Cannot start focus mode", "Unable to start focus mode for this quiz.");
      });
    }).catch(function (err) {
      console.error("Join failed:", err);
      showFocusInfo("Cannot join quiz", "Unable to join quiz in focus mode: " + (err && err.message));
    });
  }

  // Wait for a Supabase session (student-quiz.js handles redirects).
  if (window.supabase && typeof window.supabase.auth.getSession === "function") {
    window.supabase.auth.getSession().then(function (result) {
      const session = result && result.data && result.data.session;
      if (!session) return; // student-quiz will redirect to login
      initOnceAuthenticated();
    });
  } else {
    // fallback: try to initialize after a short delay
    setTimeout(function () {
      if (window.StudentQuiz) initOnceAuthenticated();
    }, 800);
  }

})();
