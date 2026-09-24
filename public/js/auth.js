/* ========================= */
/* SUPABASE REFERENCES */
/* ========================= */
// supabase client initialized in supabase-config.js

/* ========================= */
/* GLOBAL VARIABLES */
/* ========================= */
let selectedRole = "student"; // default role for registration

function setupNameInputRestrictions() {
    ["firstname", "lastname"].forEach((id) => {
        const field = document.getElementById(id);
        if (!field) return;

        field.addEventListener("input", () => {
            const cleaned = field.value.replace(/[^A-Za-z' -]/g, "");
            if (cleaned !== field.value) field.value = cleaned;
        });
    });
}

document.addEventListener("DOMContentLoaded", setupNameInputRestrictions);

/* ========================= */
/* ROLE SELECTION FUNCTION */
/* ========================= */
function selectRole(role, element) {
    selectedRole = role;
    document.querySelectorAll(".role").forEach(r => r.classList.remove("active"));
    element.classList.add("active");
}

/* ========================= */
/* FORM VALIDATION */
/* ========================= */
function validatePassword() {
    const password = document.getElementById("password")?.value || "";
    document.getElementById("length") && (document.getElementById("length").style.color = password.length >= 8 ? "green" : "#64748b");
    document.getElementById("uppercase") && (document.getElementById("uppercase").style.color = /[A-Z]/.test(password) ? "green" : "#64748b");
    document.getElementById("number") && (document.getElementById("number").style.color = /\d/.test(password) ? "green" : "#64748b");
    document.getElementById("special") && (document.getElementById("special").style.color = /[!@#$%^&*]/.test(password) ? "green" : "#64748b");

    validateForm();
}

function validateForm() {
    const firstname = document.getElementById("firstname")?.value || "";
    const lastname = document.getElementById("lastname")?.value || "";
    const email = document.getElementById("email")?.value || "";
    const password = document.getElementById("password")?.value || "";
    const confirmPassword = document.getElementById("confirmPassword")?.value || "";

    let valid = true;
    const namePattern = /^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/;

    // Name check
    if (document.getElementById("nameError")) {
        const firstOk = namePattern.test(firstname.trim());
        const lastOk = namePattern.test(lastname.trim());

        if (!firstname.trim() || !lastname.trim()) {
            document.getElementById("nameError").innerText = "Enter both first and last names.";
            valid = false;
        } else if (!firstOk || !lastOk) {
            document.getElementById("nameError").innerText = "Names must contain letters only.";
            valid = false;
        } else {
            document.getElementById("nameError").innerText = "";
        }
    }

    // Email check
    valid = valid && email.trim() && email.includes("@");

    // Password match
    if (document.getElementById("confirmError")) {
        if (password !== confirmPassword) {
            document.getElementById("confirmError").innerText = "Passwords do not match!";
            valid = false;
        } else document.getElementById("confirmError").innerText = "";
    }

    // Password strength
    const strongPassword = password.length >= 8 && /[A-Z]/.test(password) && /\d/.test(password) && /[!@#$%^&*]/.test(password);
    valid = valid && strongPassword;

    // Enable/disable buttons
    const btn = document.getElementById("registerBtn") || document.getElementById("loginBtn");
    if (btn) btn.disabled = !valid;
}

/* ========================= */
/* HELPER: GET USER PROFILE */
/* ========================= */
async function getUserProfile(userId) {
    try {
        const { data, error } = await supabase
            .from("user_profiles")
            .select("*")
            .eq("id", userId)
            .single();

        if (error) {
            console.error("Error fetching user profile:", error);
            return null;
        }

        return data;
    } catch (err) {
        console.error("Error fetching user profile:", err);
        return null;
    }
}

/* ========================= */
/* HELPER: BANNED-LOGIN REASON */
/* ========================= */
/* Supabase Auth rejects banned users with a generic "User is banned" before
   the app can read user_profiles, so the stored suspension_reason is fetched
   through the service-role /api/ban-reason endpoint (same-origin). */
async function friendlyBanMessage(email) {
    const fallback = "Your account has been suspended. Please contact your administrator.";
    try {
        // Same apiBase pattern as password-recovery.js: local dev serves the
        // page from Live Server (:5500) while /api/* lives on the backend
        // (:3000); prod uses same-origin. Hardcoded "/api/..." 404s locally.
        var endpoint = "/api/ban-reason";
        try { endpoint = ((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase) || "") + "/api/ban-reason"; } catch (e) {}
        const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: String(email || "").trim().toLowerCase() })
        });
        if (!res || !res.ok) return fallback;
        const data = await res.json().catch(() => null);
        if (!data || data.suspended !== true) return fallback;
        const reason = String((data && data.reason) || "").trim();
        return reason
            ? "Your account has been suspended. Reason: " + reason
            : fallback;
    } catch (e) {
        return fallback;
    }
}

/* ========================= */
/* HELPER: FIRST SIGN-IN PASSWORD SETUP */
/* ========================= */
/* Accounts an administrator provisions carry a temporary password and are
   flagged must_change_password. They must choose their own password before
   reaching any dashboard. */
function profileNeedsPasswordSetup(profile) {
    return Boolean(profile && profile.must_change_password === true);
}

function goToPasswordSetup() {
    window.location.href = "set-password.html";
}

/* Styled info dialog replacing native alert() on auth pages. Falls back
   to native alert only when its markup is absent from the page. */
function showAuthAlert(title, body) {
    var modal = document.getElementById("authAlertModal");
    var titleEl = document.getElementById("authAlertTitle");
    var bodyEl = document.getElementById("authAlertBody");
    var okBtn = document.getElementById("authAlertOkBtn");
    if (!modal || !titleEl || !bodyEl || !okBtn) {
        try { window.alert(String(title ? title + ". " : "") + String(body || "")); } catch (e) {}
        return;
    }
    titleEl.textContent = title || "Notice";
    bodyEl.textContent = body || "";
    modal.classList.remove("hidden");
    try { okBtn.focus(); } catch (e) {}
}

function closeAuthAlert() {
    var modal = document.getElementById("authAlertModal");
    if (modal) modal.classList.add("hidden");
}

/* ========================= */
/* REGISTER FUNCTION */
/* ========================= */
function registerUser() {
    showAuthAlert("Registration disabled", "Registration is currently disabled. Please contact your administrator to be added to the system.");
    return;
}

/* ========================= */
/* CLOUDFLARE TURNSTILE */
/* ========================= */
/* Supabase Auth CAPTCHA protection is enabled on this project, so
   signInWithPassword — and anonymous guest sign-in — must carry a Turnstile
   token, or Supabase answers "captcha protection: request disallowed
   (no captcha found)". The widget is rendered explicitly so its id is kept:
   siteverify tokens are single-use, so the widget is reset after every attempt.
   Fail closed: with no token no request is sent. */
const TURNSTILE_ACTION = "login";
const TURNSTILE_TOKEN_WAIT_MS = 10000;
let loginTurnstileWidgetId = null;
let loginTurnstileToken = "";

function loginTurnstileElement() {
    return document.getElementById("loginTurnstile");
}

function turnstileThemeName() {
    return document.documentElement.classList.contains("dark-mode") ? "dark" : "light";
}

function renderLoginTurnstileWidget() {
    const container = loginTurnstileElement();
    if (!container) return;
    if (!window.turnstile || typeof window.turnstile.render !== "function") return;
    const sitekey = container.getAttribute("data-sitekey");
    if (!sitekey) return;
    try {
        loginTurnstileWidgetId = window.turnstile.render(container, {
            sitekey,
            action: container.getAttribute("data-action") || TURNSTILE_ACTION,
            theme: turnstileThemeName(),
            callback: (token) => { loginTurnstileToken = token || ""; },
            "expired-callback": () => { loginTurnstileToken = ""; },
            "error-callback": () => { loginTurnstileToken = ""; }
        });
    } catch (error) {
        console.warn("Turnstile widget could not be rendered:", error);
        loginTurnstileWidgetId = null;
    }
}

/* api.js is loaded async, so wait briefly for it before rendering. */
function renderLoginTurnstileWhenReady(attempt) {
    if (!loginTurnstileElement()) return;
    if (!window.turnstile || typeof window.turnstile.render !== "function") {
        if (attempt < 20) window.setTimeout(() => renderLoginTurnstileWhenReady(attempt + 1), 250);
        return;
    }
    renderLoginTurnstileWidget();
}

function currentLoginTurnstileToken() {
    if (loginTurnstileWidgetId !== null && window.turnstile && typeof window.turnstile.getResponse === "function") {
        try {
            const response = window.turnstile.getResponse(loginTurnstileWidgetId);
            if (response) return response;
        } catch (error) {}
    }
    return loginTurnstileToken;
}

/* Managed mode usually solves itself; give it a moment before failing. */
function waitForLoginTurnstileToken() {
    const token = currentLoginTurnstileToken();
    if (token || loginTurnstileWidgetId === null) return Promise.resolve(token || "");
    return new Promise((resolve) => {
        let waited = 0;
        const poll = window.setInterval(() => {
            const next = currentLoginTurnstileToken();
            waited += 250;
            if (next || waited >= TURNSTILE_TOKEN_WAIT_MS) {
                window.clearInterval(poll);
                resolve(next || "");
            }
        }, 250);
    });
}

/* Tokens are single-use: clear the widget so a retry gets a fresh one. */
function resetLoginTurnstileWidget() {
    loginTurnstileToken = "";
    if (loginTurnstileWidgetId === null) return;
    try {
        window.turnstile.reset(loginTurnstileWidgetId);
    } catch (error) {}
}

/* The page's theme toggle re-renders the widget so it matches the card. */
window.alRefreshTurnstileTheme = function () {
    if (loginTurnstileWidgetId === null) return;
    try {
        window.turnstile.remove(loginTurnstileWidgetId);
    } catch (error) {}
    loginTurnstileWidgetId = null;
    loginTurnstileToken = "";
    renderLoginTurnstileWidget();
};

/* Guest sign-in (js/guest.js -> AssemblyLabAuth.continueAsGuest) is
   captcha-gated too, so hand those helpers to the guest button as well. */
window.alLoginCaptcha = {
    token: currentLoginTurnstileToken,
    wait: waitForLoginTurnstileToken,
    reset: resetLoginTurnstileWidget
};

document.addEventListener("DOMContentLoaded", () => {
    if (loginTurnstileElement()) renderLoginTurnstileWhenReady(0);
});

/* ========================= */
/* LOGIN FUNCTION */
/* ========================= */
async function loginUser() {
    const email = document.getElementById("loginEmail").value;
    const password = document.getElementById("loginPassword").value;

    const btn = document.getElementById("loginBtn");
    btn.disabled = true;
    btn.innerText = "Logging in...";

    console.log("Login: attempting login for", email);
    
    // Supabase CAPTCHA protection is on, so a sign-in without a Turnstile token
    // is rejected. Fail closed: with no token no request is sent.
    const captchaToken = await waitForLoginTurnstileToken();
    if (!captchaToken) {
        resetLoginTurnstileWidget();
        btn.disabled = false;
        btn.innerText = "Login";
        if (loginTurnstileWidgetId === null) {
            showAuthAlert("Verification unavailable", "The verification challenge could not load. Allow challenges.cloudflare.com for this page, then reload and try again.");
        } else {
            showAuthAlert("Verification required", "Please complete the verification challenge above, then try again.");
        }
        return;
    }

    return supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken }
    })
        .then(async ({ data, error }) => {
            console.log("Login: response received", { error: error ? error.message : "none", hasUser: !!data.user });
            
            if (error) throw error;
            if (!data.user) throw new Error("Login failed");

            // A fresh sign-in always re-checks the temporary-password flag.
            try { sessionStorage.removeItem("assemblyLabPasswordSetupDone"); } catch (e) {}

            // Fetch user profile from the user_profiles table
            let profile = await getUserProfile(data.user.id);

            // If no profile exists, auto-create one with available columns
            if (!profile) {
                const { data: newProfile, error: insertError } = await supabase
                    .from("user_profiles")
                    .insert({
                        id: data.user.id,
                        email: data.user.email,
                        role: "student",
                        approved: true,
                        created_at: new Date().toISOString()
                    })
                    .select()
                    .single();

                if (insertError) {
                    console.error("Failed to auto-create profile:", insertError);
                    throw new Error("User profile not found. Please contact your administrator.");
                }
                profile = newProfile;
            }

            // Get role and approved status from profile
            const role = profile.role || "student";
            const approved = profile.approved !== false;
            
            console.log("Login: profile role:", role);

            // Temporary password from an administrator: the student must choose
            // their own password before entering the app.
            if (profileNeedsPasswordSetup(profile)) {
                console.log("Login: password setup required");
                goToPasswordSetup();
                return;
            }

            // Route directly according to the database role. Approved teachers
            // can switch workspaces later from the shared profile menu.
            const normalizedRole = String(role || "").trim().toLowerCase();
            // If the user has a pending teacher request, treat them as student for login
            // (their role stays "teacher_pending" while admin reviews, but they can still use student features)
            if (normalizedRole === "teacher_pending") {
                console.log("Login: user has pending teacher request, redirecting as student");
                redirectUser("student", true);
                return;
            }

            console.log("Login: redirecting to role:", role);
            redirectUser(role, approved);
        })
        .catch(async (error) => {
            console.log('Login error:', error);
            let msg = "An error occurred. Please try again.";

            if (error && error.message) {
                if (error.message.includes("Invalid login credentials")) {
                    msg = "Invalid email or password. Please try again.";
                } else if (error.message.includes("Email not confirmed")) {
                    msg = "Please confirm your email address.";
                } else if (/captcha/i.test(error.message)) {
                    msg = "Verification failed. Please complete the verification challenge and try again.";
                } else if (/banned|suspended/i.test(error.message)) {
                    // Supabase Auth blocks banned users before the app can read
                    // the profile, so fetch the stored suspension reason.
                    msg = await friendlyBanMessage(email);
                } else {
                    msg = error.message;
                }
            }
            showAuthAlert("Sign-in failed", msg);
        })
        .finally(() => {
            btn.disabled = false;
            btn.innerText = "Login";
            // Turnstile tokens are single-use: a retry needs a fresh widget state.
            resetLoginTurnstileWidget();
        });
}

/* ========================= */
/* GOOGLE SIGN-IN */
/* ========================= */
function signInWithGoogle() {
    showAuthAlert("Google sign-in disabled", "Google sign-in is currently disabled. Please use email and password to login.");
}

/* ========================= */
/* REDIRECT BASED ON ROLE */
/* ========================= */
function redirectUser(role, approved) {
    const normalizedRole = String(role || "").trim().toLowerCase();
    localStorage.removeItem("selectedLoginRole");
    localStorage.setItem("userRole", normalizedRole || "student");

    if (normalizedRole === "student" || normalizedRole === "teacher_pending") {
        localStorage.setItem("assemblyLabActiveWorkspace", "student");
        window.location.href = "student-home.html";
        return;
    }

    // Guest sessions always land on the student home (teacher tools stay
    // reachable through the workspace switch).
    if (normalizedRole === "guest") {
        localStorage.setItem("assemblyLabActiveWorkspace", "student");
        window.location.href = "student-home.html";
        return;
    }

    // Guest-gate flows pass ?next=<page.html> so a real sign-in returns to
    // the gated page. Only same-directory .html targets are honored; the
    // target page's own role guard still applies.
    try {
        const rawNext = new URLSearchParams(window.location.search).get("next");
        if (rawNext && /^[A-Za-z0-9_\-]+\.html(\?[^#]*)?(#.*)?$/.test(rawNext)) {
            window.location.href = rawNext;
            return;
        }
    } catch (nextError) { /* fall through to role routing */ }

    if (normalizedRole === "professor" || normalizedRole === "teacher") {
        if (approved === false) {
            localStorage.setItem("assemblyLabActiveWorkspace", "student");
            window.location.href = "student-home.html";
            return;
        }
        localStorage.setItem("assemblyLabActiveWorkspace", "professor");
        window.location.href = "professor-dashboard.html";
        return;
    }

    if (normalizedRole === "admin") {
        localStorage.removeItem("assemblyLabActiveWorkspace");
        window.location.href = "admin-dashboard.html";
        return;
    }

window.location.href = "/";
}

/* ========================= */
/* PASSWORD TOGGLE FUNCTIONS */
/* ========================= */
function togglePassword(id) {
    const field = document.getElementById(id);
    field.type = field.type === "password" ? "text" : "password";
}

function toggleLoginPassword() {
    togglePassword("loginPassword");
}

/* ========================= */
/* LOGOUT FUNCTION */
/* ========================= */
async function logoutUser() {
    try {
        if (!window.AssemblyLabAuth) throw new Error("Authentication is unavailable.");
        await window.AssemblyLabAuth.signOut({ redirectTo: "/" });
    } catch (err) {
        console.error("Logout error:", err);
        showAuthAlert("Sign-out failed", "Logout failed. Your session is still active. Please try again.");
    }
}

/* ========================= */
/* CHECK AUTH STATE ON PAGE LOAD */
/* ========================= */
document.addEventListener("DOMContentLoaded", async () => {
    const authOkBtn = document.getElementById("authAlertOkBtn");
    if (authOkBtn) authOkBtn.addEventListener("click", closeAuthAlert);
    const authModal = document.getElementById("authAlertModal");
    if (authModal) {
        authModal.addEventListener("click", function (event) {
            if (event.target === authModal) closeAuthAlert();
        });
        document.addEventListener("keydown", function (event) {
            if ((event.key === "Escape" || event.key === "Esc") && !authModal.classList.contains("hidden")) closeAuthAlert();
        });
    }
    const resetSuccess = document.getElementById("resetSuccess");
    if (resetSuccess && new URLSearchParams(window.location.search).get("reset") === "success") {
        resetSuccess.classList.add("show");
    }

    // Only clear userRole on login/register pages (not on dashboard pages)
    // This allows the dashboard to use the cached role for display purposes
    if (window.location.pathname.includes("login.html") || window.location.pathname.includes("register.html")) {
        localStorage.removeItem("userRole");
    }

    try {
        console.log("Auth check: checking session on", window.location.pathname);
        const { data, error } = await supabase.auth.getSession();
        
        console.log("Auth check: session result:", data.session ? "found" : "not found", "error:", error ? error.message : "none");

        if (error) {
            console.error("Error getting session:", error);
            return;
        }

        const session = data.session;

        // If on login page and a user session token exists
        if (session && (window.location.pathname.includes("login.html") || window.location.pathname.includes("register.html"))) {
            const profile = await getUserProfile(session.user.id);

            if (profile) {
                // Temporary password from an administrator: finish setup first.
                if (profileNeedsPasswordSetup(profile)) {
                    goToPasswordSetup();
                    return;
                }

                // Get role and approved status from profile
                const role = profile.role || "student";
                const approved = profile.approved !== false;
                const normalizedRole = String(role || "").trim().toLowerCase();

                // If user has pending teacher request, redirect as student
                if (normalizedRole === "teacher_pending") {
                    console.log("Session check: user has pending teacher request, redirecting as student");
                    redirectUser("student", true);
                    return;
                }

                redirectUser(role, approved);
            } else {
                console.warn("Session detected but no database user_profile found. Force clearing stale auth token.");
                if (window.AssemblyLabAuth) {
                    await window.AssemblyLabAuth.signOut({ redirectTo: "login.html" });
                } else {
                    await supabase.auth.signOut();
                }
            }
        }
    } catch (err) {
        console.error("Auth state check error:", err);
    }
});