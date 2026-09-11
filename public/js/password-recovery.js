(function () {
  "use strict";

  var recoveryMarker = "assemblylabPasswordRecovery";
  var passwordPolicy = {
    length: function (value) { return value.length >= 8; },
    upper: function (value) { return /[A-Z]/.test(value); },
    number: function (value) { return /\d/.test(value); },
    special: function (value) { return /[!@#$%^&*]/.test(value); }
  };
  var initialRecoveryAccessToken = getRecoveryAccessToken();

  function showMessage(element, message, type) {
    if (!element) return;
    element.textContent = message;
    element.className = "message show " + type;
  }

  function getRecoveryRedirectUrl() {
    return new URL("reset-password.html", window.location.href).href;
  }

  function getRecoveryAccessToken() {
    try {
      var hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      if (hash.get("type") === "recovery" && hash.get("access_token")) {
        return hash.get("access_token");
      }
    } catch (error) {}
    return null;
  }

  function getRecoveryQueryParams() {
    try {
      var params = new URLSearchParams(window.location.search || "");
      return {
        code: params.get("code"),
        tokenHash: params.get("token_hash"),
        type: params.get("type"),
        hasCodeOrToken: Boolean(params.get("code") || params.get("token_hash"))
      };
    } catch (error) {
      return { code: null, tokenHash: null, type: null, hasCodeOrToken: false };
    }
  }

  function cleanRecoveryQueryParams() {
    try {
      var url = new URL(window.location.href);
      if (url.searchParams.has("code") || url.searchParams.has("token_hash")) {
        url.searchParams.delete("code");
        url.searchParams.delete("token_hash");
        url.searchParams.delete("type");
        window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
      }
    } catch (error) {}
  }

  function markRecoverySession(userId) {
    try {
      sessionStorage.setItem(recoveryMarker, JSON.stringify({ userId: userId, createdAt: Date.now() }));
    } catch (error) {
      console.warn("Unable to store recovery state:", error);
    }
  }

  function hasRecentRecoveryMarker(userId) {
    try {
      var marker = JSON.parse(sessionStorage.getItem(recoveryMarker) || "null");
      return Boolean(marker && marker.userId === userId && Date.now() - marker.createdAt < 60 * 60 * 1000);
    } catch (error) {
      return false;
    }
  }

  function clearRecoveryMarker() {
    try { sessionStorage.removeItem(recoveryMarker); } catch (error) {}
  }

  function displayUserEmail(email) {
    var emailElement = document.getElementById("resetEmailDisplay");
    if (emailElement && email) {
      emailElement.textContent = email;
    }
  }

  function hideResetLoading() {
    var loading = document.getElementById("resetLoading");
    if (loading) loading.hidden = true;
  }

  function getBackendResetEndpoint() {
    try {
      return ((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || "") + "/api/request-reset";
    } catch (error) {
      return "/api/request-reset";
    }
  }

  /* Backend-first reset: the app server generates the recovery link and mails
     it via Gmail (Supabase's own SMTP is unreliable on this project).
     Returns "sent" | "invalid" | "limited" | "failed" | "fallback".
     "fallback" means the backend is unreachable/missing — only then does the
     caller try Supabase directly. */
  async function tryBackendReset(email) {
    if (typeof fetch !== "function") return "fallback";
    var controller = null;
    var timer = null;
    try {
      var fetchOptions = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email, redirectTo: getRecoveryRedirectUrl() })
      };
      if (typeof AbortController !== "undefined") {
        controller = new AbortController();
        fetchOptions.signal = controller.signal;
        timer = window.setTimeout(function () { try { controller.abort(); } catch (abortError) {} }, 15000);
      }
      var response = await fetch(getBackendResetEndpoint(), fetchOptions);
      if (response.ok) return "sent";
      if (response.status === 400) return "invalid";
      if (response.status === 429) return "limited";
      if (response.status === 404 || response.status === 501) return "fallback";
      return "failed";
    } catch (error) {
      return "fallback";
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  }

  function initRequestPage() {
    var form = document.getElementById("resetRequestForm");
    if (!form) return;

    var emailField = document.getElementById("resetEmail");
    var button = document.getElementById("resetRequestBtn");
    var message = document.getElementById("resetRequestMessage");
    if (!emailField || !button) return;

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      var rawValue = emailField.value != null ? String(emailField.value) : "";
      var email = rawValue.trim().toLowerCase();
      var valid = Boolean(email) && /.+@.+\..+/.test(email);
      try {
        if (typeof emailField.checkValidity === "function" && !emailField.checkValidity()) valid = false;
      } catch (checkError) {}
      if (!valid) {
        showMessage(message, "Enter a valid email address.", "error");
        try { emailField.focus(); } catch (focusError) {}
        return;
      }

      button.disabled = true;
      button.textContent = "Sending...";
      message.className = "message";

      try {
        var backendResult = await tryBackendReset(email);
        if (backendResult === "sent") {
          showMessage(message, "If an account exists for this email, a secure reset link has been sent. Check your inbox and spam folder.", "success");
          try { form.reset(); } catch (resetError) {}
          try { emailField.value = ""; } catch (clearError) {}
          return;
        }
        if (backendResult === "invalid") {
          showMessage(message, "Enter a valid email address.", "error");
          return;
        }
        if (backendResult === "limited") {
          showMessage(message, "Too many reset attempts. Please wait a few minutes and try again.", "error");
          return;
        }
        if (backendResult === "failed") {
          showMessage(message, "We could not send the reset email right now. Please try again in a moment.", "error");
          return;
        }
        /* "fallback": backend unreachable — try Supabase directly. */
        if (typeof supabase === "undefined" || !supabase || !supabase.auth) {
          showMessage(message, "Password reset is unavailable right now. Check your connection and try again.", "error");
          return;
        }
        var result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: getRecoveryRedirectUrl() });
        if (result.error) throw result.error;
        showMessage(message, "If an account exists for this email, a secure reset link has been sent. Check your inbox and spam folder.", "success");
        try { form.reset(); } catch (resetError) {}
        try { emailField.value = ""; } catch (clearError) {}
      } catch (error) {
        console.error("Password reset request failed:", error);
        showMessage(message, "We could not send the reset email right now. Please try again in a moment.", "error");
      } finally {
        button.disabled = false;
        button.textContent = "Send reset link";
      }
    });
  }

  function updateRequirements() {
    var passwordEl = document.getElementById("newPassword");
    var confirmationEl = document.getElementById("confirmNewPassword");
    var buttonEl = document.getElementById("passwordUpdateBtn");
    if (!passwordEl || !confirmationEl || !buttonEl) return;
    var password = passwordEl.value || "";
    var confirmation = confirmationEl.value || "";
    var checks = {
      reqLength: passwordPolicy.length(password),
      reqUpper: passwordPolicy.upper(password),
      reqNumber: passwordPolicy.number(password),
      reqSpecial: passwordPolicy.special(password),
      reqMatch: Boolean(password) && password === confirmation
    };

    Object.keys(checks).forEach(function (id) {
      var item = document.getElementById(id);
      if (item) item.className = checks[id] ? "valid" : "invalid";
    });

    buttonEl.disabled = !(
      checks.reqLength && checks.reqUpper && checks.reqNumber && checks.reqSpecial && checks.reqMatch
    );
  }

  function setupPasswordToggles() {
    document.querySelectorAll("[data-toggle-password]").forEach(function (button) {
      if (button.dataset.toggleWired) return;
      button.dataset.toggleWired = "true";
      button.addEventListener("click", function () {
        var field = document.getElementById(button.getAttribute("data-toggle-password"));
        if (!field) return;
        var showing = field.type === "password";
        field.type = showing ? "text" : "password";
        button.setAttribute("aria-label", showing ? "Hide password" : "Show password");
      });
    });
  }

  function showInvalidReset(message) {
    var resetCard = document.getElementById("resetCard");
    var invalidReset = document.getElementById("invalidReset");
    var invalidMessage = document.getElementById("invalidResetMessage");
    hideResetLoading();
    if (resetCard) resetCard.hidden = true;
    if (invalidMessage && message) invalidMessage.textContent = message;
    if (invalidReset) invalidReset.classList.add("show");
  }

  function showResetForm(session) {
    var resetCard = document.getElementById("resetCard");
    var invalidReset = document.getElementById("invalidReset");
    if (!resetCard) return;
    hideResetLoading();
    markRecoverySession(session.user.id);
    resetCard.hidden = false;
    if (invalidReset) invalidReset.classList.remove("show");
    displayUserEmail(session.user.email);
    setupPasswordToggles();

    var password = document.getElementById("newPassword");
    var confirmation = document.getElementById("confirmNewPassword");
    if (!password || !confirmation || password.dataset.recoveryWired) return;
    password.dataset.recoveryWired = "true";
    password.addEventListener("input", updateRequirements);
    confirmation.addEventListener("input", updateRequirements);
    updateRequirements();

    document.getElementById("passwordUpdateForm").addEventListener("submit", async function (event) {
      event.preventDefault();
      updateRequirements();
      var button = document.getElementById("passwordUpdateBtn");
      var message = document.getElementById("passwordUpdateMessage");
      if (button.disabled) {
        showMessage(message, "Choose a password that meets all requirements and confirm it.", "error");
        return;
      }

      button.disabled = true;
      button.textContent = "Updating...";
      try {
        var updateResult = await supabase.auth.updateUser({ password: password.value });
        if (updateResult.error) throw updateResult.error;
        clearRecoveryMarker();
        var signOutResult = await supabase.auth.signOut();
        if (signOutResult.error) {
          console.warn("Password updated, but the recovery session could not be ended:", signOutResult.error);
        }
        window.location.replace("login.html?reset=success");
      } catch (error) {
        console.error("Password update failed:", error);
        showMessage(message, "We could not update your password. The reset link may have expired; request a new one and try again.", "error");
        button.disabled = false;
        button.textContent = "Update password";
      }
    });
  }

  async function initUpdatePage() {
    var resetCard = document.getElementById("resetCard");
    if (!resetCard) return;

    if (typeof supabase === "undefined" || !supabase || !supabase.auth) {
      console.error("Password reset session check failed: Supabase client unavailable.");
      showInvalidReset("Password reset is unavailable right now. Check your connection and open the reset link again.");
      return;
    }

    var recoveryEventReceived = false;
    var recoveryEventSession = null;
    var authSubscription = null;
    try {
      authSubscription = supabase.auth.onAuthStateChange(function (event, session) {
        if ((event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") && session && session.user) {
          recoveryEventReceived = true;
          recoveryEventSession = session;
        }
      });
    } catch (error) {
      console.warn("Unable to subscribe to recovery events:", error);
    }

    try {
      var query = getRecoveryQueryParams();

      /* PKCE flow (?code=...): current Supabase default. Must be exchanged
         for a session before getSession() can see the recovery user. */
      if (query.code && typeof supabase.auth.exchangeCodeForSession === "function") {
        var exchangeResult = await supabase.auth.exchangeCodeForSession(query.code);
        if (exchangeResult.error) throw exchangeResult.error;
        cleanRecoveryQueryParams();
      } else if (query.tokenHash && query.type) {
        /* Token-hash flow (?token_hash=...&type=recovery). */
        var verifyResult = await supabase.auth.verifyOtp({ token_hash: query.tokenHash, type: query.type });
        if (verifyResult.error) throw verifyResult.error;
        cleanRecoveryQueryParams();
      }

      /* Give the client a moment to settle PASSWORD_RECOVERY / SIGNED_IN
         events from an implicit (#access_token) link before deciding. */
      for (var attempt = 0; attempt < 10 && !recoveryEventReceived; attempt++) {
        var earlyResult = await supabase.auth.getSession();
        if (earlyResult.data && earlyResult.data.session) break;
        await new Promise(function (resolve) { window.setTimeout(resolve, 150); });
      }

      var result = await supabase.auth.getSession();
      if (result.error) throw result.error;
      var session = (recoveryEventSession && recoveryEventSession.user) ? recoveryEventSession : result.data.session;
      var tokenMatches = Boolean(session && initialRecoveryAccessToken && session.access_token === initialRecoveryAccessToken);
      var isAuthorized = Boolean(session && session.user && (recoveryEventReceived || tokenMatches || query.hasCodeOrToken || hasRecentRecoveryMarker(session.user.id)));
      if (!isAuthorized) {
        /* No recovery material in the URL and no usable session: this is a
           direct visit or an expired/used link. Keep the explanatory card. */
        showInvalidReset();
        return;
      }

      showResetForm(session);
    } catch (error) {
      console.error("Password reset session check failed:", error);
      var message = "This password reset link could not be verified. Request a new link and try again.";
      if (error && /expired|invalid|used|already/i.test(error.message || "")) {
        message = "This password reset link is invalid, expired, or has already been used. Request a new link and try again.";
      }
      showInvalidReset(message);
    } finally {
      if (authSubscription && authSubscription.data && authSubscription.data.subscription) {
        authSubscription.data.subscription.unsubscribe();
      }
    }
  }

  initRequestPage();
  initUpdatePage();
})();