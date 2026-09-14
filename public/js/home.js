const routerTitle = document.getElementById("routerTitle");
const routerMessage = document.getElementById("routerMessage");

function updateRouterMessage(title, message) {
    if (routerTitle) routerTitle.innerText = title;
    if (routerMessage) routerMessage.innerText = message;
}

function sendToRoleDashboard(role, approved) {
    const normalizedRole = String(role || "").trim().toLowerCase();

if (normalizedRole === "professor" || normalizedRole === "teacher") {
        if (approved === false) {
            localStorage.setItem("assemblyLabActiveWorkspace", "student");
            window.location.href = "student-home.html";
            return;
        }
        window.location.href = "professor-dashboard.html";
        return;
    }

    if (normalizedRole === "student") {
        window.location.href = "student-home.html";
        return;
    }

    if (normalizedRole === "admin") {
        window.location.href = "admin-dashboard.html";
        return;
    }

    updateRouterMessage(
        "Role not configured",
        "Your account has no valid role assigned yet. Please contact support."
    );
    setTimeout(() => {
        window.location.href = "login.html";
    }, 2000);
}

async function checkAuthAndRoute() {
    updateRouterMessage("Almost there...", "Loading your role and workspace.");

    // Check if the script library loaded successfully from CDN
    if (typeof window.supabase === 'undefined') {
        console.error("Supabase client is missing. The network script failed to load.");
        updateRouterMessage("Network Error", "Unable to load security provider. Retrying...");
        setTimeout(() => { window.location.reload(); }, 3000);
        return;
    }

    try {
        // 1. Read active token details directly
        const { data: { session }, error: sessionError } = await window.supabase.auth.getSession();
        
        if (sessionError || !session || !session.user) {
            updateRouterMessage("Session expired", "Redirecting you to login.");
            setTimeout(() => {
                window.location.href = "login.html";
            }, 1000);
            return;
        }

        // 2. Fetch profile from user_profiles table using the active user ID
        const { data: profile, error: profileError } = await window.supabase
            .from("user_profiles")
            .select("*")
            .eq("id", session.user.id)
            .maybeSingle();

        if (profileError || !profile) {
            console.error("Profile query mismatch:", profileError);
            updateRouterMessage(
                "Profile Not Found",
                "Account configuration data missing. Returning to login page."
            );
            setTimeout(() => { window.location.href = "login.html"; }, 2000);
            return;
        }

        // 3. Route directly to the corresponding landing dashboard
        // user_profiles has no 'role' column — default to "student"
        const role = profile.role || "student";
        sendToRoleDashboard(role, profile.approved !== false);

    } catch (error) {
        console.error("System routing exception caught:", error);
        updateRouterMessage("Routing Failed", "An error occurred. Returning to login.");
        setTimeout(() => { window.location.href = "login.html"; }, 1500);
    }
}

// Instantiate check on layout compilation completion
document.addEventListener("DOMContentLoaded", checkAuthAndRoute);
