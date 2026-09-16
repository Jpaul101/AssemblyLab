// First sign-in password setup. Students provisioned by an administrator sign
// in with a temporary password and land here (see js/auth.js -> goToPasswordSetup)
// to choose their own before entering the app.
//
// The password itself is changed through Supabase Auth. The must_change_password
// flag is cleared with the complete_password_setup() RPC (migration 032), since
// migration 016 does not grant the browser direct update on that column.
(function () {
  "use strict";

  var state = { role: "student", userId: "" };

  var passwordPolicy = {
    length: function (value) { return value.length >= 8; },
    upper: function (value) { return /[A-Z]/.test(value); },
    number: function (value) { return /\d/.test(value); },
    special: function (value) { return /[!@#$%^&*]/.test(value); }
  };

  function el(id) { return document.getElementById(id); }

  function setText(id, value) {
    var node = el(id);
    if (node) node.textContent = value;
  }

  function showMessage(message, type) {
    var node = el("setupMessage");
    if (!node) return;
    node.textContent = message || "";
    node.className = "message" + (message ? " show " + (type || "error") : "");
  }

  function updateRequirements() {
    var password = el("newPassword") ? el("newPassword").value || "" : "";
    var confirmation = el("confirmNewPassword") ? el("confirmNewPassword").value || "" : "";
    var checks = {
      reqLength: passwordPolicy.length(password),
      reqUpper: passwordPolicy.upper(password),
      reqNumber: passwordPolicy.number(password),
      reqSpecial: passwordPolicy.special(password),
      reqMatch: Boolean(password) && password === confirmation
    };

    Object.keys(checks).forEach(function (id) {
      var item = el(id);
      if (item) item.className = checks[id] ? "valid" : "invalid";
    });

    var button = el("passwordSetupBtn");
    if (button) {
      button.disabled = !(checks.reqLength && checks.reqUpper && checks.reqNumber && checks.reqSpecial && checks.reqMatch);
    }
    return checks;
  }

  // The Save button ships disabled (set-password.html) and updateRequirements()
  // is the only thing that can enable it, so both fields need to drive it while
  // the student types. Without these listeners the requirements list and the
  // button state froze at their initial empty-password values: the checklist
  // never turned green, the button stayed disabled, and a disabled submit
  // button swallows the click — so nothing happened and no message appeared.
  // Same wiring as password-recovery.js.
  function wireRequirementInputs() {
    ["newPassword", "confirmNewPassword"].forEach(function (id) {
      var field = el(id);
      if (!field || field.dataset.setupWired) return;
      field.dataset.setupWired = "true";
      field.addEventListener("input", updateRequirements);
    });
  }

  function setupPasswordToggles() {
    document.querySelectorAll("[data-toggle-password]").forEach(function (button) {
      button.addEventListener("click", function () {
        var field = el(button.getAttribute("data-toggle-password"));
        if (!field) return;
        var showing = field.type === "password";
        field.type = showing ? "text" : "password";
        button.setAttribute("aria-label", showing ? "Hide password" : "Show password");
      });
    });
  }

  function homeForRole(role) {
    var normalized = String(role || "").toLowerCase();
    if (normalized === "professor" || normalized === "teacher") return "professor-dashboard.html";
    if (normalized === "admin") return "admin-dashboard.html";
    return "student-home.html";
  }

  async function clearPasswordFlag() {
    try {
      var result = await window.supabase.rpc("complete_password_setup");
      if (result && result.error) {
        console.warn("Password flag not cleared:", result.error.message || result.error);
      }
    } catch (error) {
      console.warn("Password flag not cleared:", error);
    }
  }

  async function submitPassword(event) {
    event.preventDefault();
    var checks = updateRequirements();
    if (!(checks.reqLength && checks.reqUpper && checks.reqNumber && checks.reqSpecial && checks.reqMatch)) {
      showMessage("Choose a password that meets all requirements and confirm it.", "error");
      return;
    }

    var button = el("passwordSetupBtn");
    if (button) {
      button.disabled = true;
      button.textContent = "Saving...";
    }
    showMessage("", "");

    try {
      var result = await window.supabase.auth.updateUser({ password: el("newPassword").value });
      if (result.error) throw result.error;

      // Guard against a redirect loop if the flag RPC is unavailable: the
      // dashboard skips re-prompting for this tab once the password is set.
      try { sessionStorage.setItem("assemblyLabPasswordSetupDone", state.userId); } catch (e) {}

      await clearPasswordFlag();
      showMessage("Password saved. Taking you to your dashboard...", "success");
      window.setTimeout(function () { window.location.replace(homeForRole(state.role)); }, 900);
    } catch (error) {
      console.error("Password setup failed:", error);
      showMessage("Could not save your password. Please try again.", "error");
      if (button) {
        button.disabled = false;
        button.textContent = "Save password";
      }
    }
  }

  async function init() {
    try {
      var client = window.supabase;
      if (!client) { window.location.href = "login.html"; return; }

      var sessionResult = await client.auth.getSession();
      var session = sessionResult && sessionResult.data && sessionResult.data.session;
      if (!session || !session.user) { window.location.href = "login.html"; return; }

      setText("setupEmail", session.user.email || "");

      var profileRes = await client
        .from("user_profiles")
        .select("role,must_change_password")
        .eq("id", session.user.id)
        .maybeSingle();
      var profile = (profileRes && profileRes.data) || {};
      state.role = profile.role || "student";
      state.userId = session.user.id;

      var temporary = profile.must_change_password === true;
      setText("setupSub", temporary
        ? "You signed in with a temporary password. Create your own password to continue."
        : "Choose a new password for your account.");
      var tempNote = el("setupTempNote");
      if (tempNote) tempNote.style.display = temporary ? "" : "none";

      setupPasswordToggles();
      wireRequirementInputs();
      var form = el("passwordSetupForm");
      if (form) form.addEventListener("submit", submitPassword);

      var signOut = el("setupSignOut");
      if (signOut) {
        signOut.addEventListener("click", function (event) {
          event.preventDefault();
          if (window.AssemblyLabAuth) {
            window.AssemblyLabAuth.signOut({ redirectTo: "login.html" });
          } else {
            client.auth.signOut().then(function () { window.location.href = "login.html"; });
          }
        });
      }

      updateRequirements();
    } catch (error) {
      console.error("Password setup init error:", error);
      showMessage("Unable to load your account. Please sign in again.", "error");
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
