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
    var hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    return hash.get("type") === "recovery" ? hash.get("access_token") : null;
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

  function initRequestPage() {
    var form = document.getElementById("resetRequestForm");
    if (!form) return;

    var emailField = document.getElementById("resetEmail");
    var button = document.getElementById("resetRequestBtn");
    var message = document.getElementById("resetRequestMessage");

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      var email = emailField.value.trim().toLowerCase();
      if (!email || !emailField.checkValidity()) {
        showMessage(message, "Enter a valid email address.", "error");
        emailField.focus();
        return;
      }

      button.disabled = true;
      button.textContent = "Sending...";
      message.className = "message";

      try {
        var result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: getRecoveryRedirectUrl() });
        if (result.error) throw result.error;
        showMessage(message, "If an account exists for this email, a secure reset link has been sent. Check your inbox and spam folder.", "success");
        form.reset();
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
    var password = document.getElementById("newPassword").value;
    var confirmation = document.getElementById("confirmNewPassword").value;
    var checks = {
      reqLength: passwordPolicy.length(password),
      reqUpper: passwordPolicy.upper(password),
      reqNumber: passwordPolicy.number(password),
      reqSpecial: passwordPolicy.special(password),
      reqMatch: Boolean(password) && password === confirmation
    };

    Object.keys(checks).forEach(function (id) {
      var item = document.getElementById(id);
      item.className = checks[id] ? "valid" : "invalid";
    });

    document.getElementById("passwordUpdateBtn").disabled = !(
      checks.reqLength && checks.reqUpper && checks.reqNumber && checks.reqSpecial && checks.reqMatch
    );
  }

  function setupPasswordToggles() {
    document.querySelectorAll("[data-password-toggle]").forEach(function (button) {
      button.addEventListener("click", function () {
        var field = document.getElementById(button.getAttribute("data-password-toggle"));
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
    if (resetCard) resetCard.hidden = true;
    if (invalidMessage && message) invalidMessage.textContent = message;
    if (invalidReset) invalidReset.classList.add("show");
  }

  async function initUpdatePage() {
    var resetCard = document.getElementById("resetCard");
    if (!resetCard) return;

    var recoveryEventReceived = false;
    var authSubscription = supabase.auth.onAuthStateChange(function (event, session) {
      if (event === "PASSWORD_RECOVERY" && session && session.user) {
        recoveryEventReceived = true;
        markRecoverySession(session.user.id);
        resetCard.hidden = false;
        document.getElementById("invalidReset").classList.remove("show");
      }
    });

    try {
      var result = await supabase.auth.getSession();
      if (result.error) throw result.error;
      var session = result.data.session;
      var tokenMatches = Boolean(session && initialRecoveryAccessToken && session.access_token === initialRecoveryAccessToken);
      var isAuthorized = Boolean(session && session.user && (recoveryEventReceived || tokenMatches || hasRecentRecoveryMarker(session.user.id)));
      if (!isAuthorized) {
        showInvalidReset();
        return;
      }

      markRecoverySession(session.user.id);
      resetCard.hidden = false;
      document.getElementById("invalidReset").classList.remove("show");
      setupPasswordToggles();

      var password = document.getElementById("newPassword");
      var confirmation = document.getElementById("confirmNewPassword");
      password.addEventListener("input", updateRequirements);
      confirmation.addEventListener("input", updateRequirements);
      /* Shoelace sl-input emits sl-input rather than a native input event. */
      password.addEventListener("sl-input", updateRequirements);
      confirmation.addEventListener("sl-input", updateRequirements);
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
    } catch (error) {
      console.error("Password reset session check failed:", error);
      showInvalidReset("This password reset link could not be verified. Request a new link and try again.");
    } finally {
      if (authSubscription && authSubscription.data && authSubscription.data.subscription) {
        authSubscription.data.subscription.unsubscribe();
      }
    }
  }

  initRequestPage();
  initUpdatePage();
})();