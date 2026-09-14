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
/* LOGIN FUNCTION */
/* ========================= */
function loginUser() {
    const email = document.getElementById("loginEmail").value;
    const password = document.getElementById("loginPassword").value;

    const btn = document.getElementById("loginBtn");
    btn.disabled = true;
    btn.innerText = "Logging in...";

    console.log("Login: attempting login for", email);
    
    supabase.auth.signInWithPassword({
        email,
        password
    })
        .then(async ({ data, error }) => {
            console.log("Login: response received", { error: error ? error.message : "none", hasUser: !!data.user });
            
            if (error) throw error;
            if (!data.user) throw new Error("Login failed");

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
        .catch((error) => {
            console.log('Login error:', error);
            let msg = "An error occurred. Please try again.";

            if (error && error.message) {
                if (error.message.includes("Invalid login credentials")) {
                    msg = "Invalid email or password. Please try again.";
                } else if (error.message.includes("Email not confirmed")) {
                    msg = "Please confirm your email address.";
                } else {
                    msg = error.message;
                }
            }
            showAuthAlert("Sign-in failed", msg);
        })
        .finally(() => {
            btn.disabled = false;
            btn.innerText = "Login";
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