(function () {
  var elements = {
    pendingMessage: document.getElementById('pendingMessage'),
    statusChip: document.getElementById('statusChip'),
    refreshBtn: document.getElementById('refreshStatus'),
    signOutBtn: document.getElementById('signOutBtn'),
    continueAsStudentBtn: document.getElementById('continueAsStudentBtn'),
    rejectedActions: document.getElementById('rejectedActions'),
    reapplyBtn: document.getElementById('reapplyBtn'),
    registerAgainBtn: document.getElementById('registerAgainBtn')
  };

  function setPendingMessage(message) {
    if (elements.pendingMessage) elements.pendingMessage.textContent = message;
  }

  function toBoolean(value) {
    return value === true || value === 'true' || value === 1 || value === '1';
  }

  function setStatusChip(state, label) {
    if (!elements.statusChip) return;
    elements.statusChip.classList.remove('pending', 'approved', 'rejected');
    elements.statusChip.classList.add(state);
    elements.statusChip.textContent = label;
  }

  function toggleRejectedActions(show) {
    if (!elements.rejectedActions) return;
    elements.rejectedActions.classList.toggle('hidden', !show);
  }

  function isStudentRole(role) {
    return role === 'student' || role === '' || role === 'user';
  }

  function applyTeacherStatus(data) {
    var role = String(data.role || '').trim().toLowerCase();
    var isApproved = toBoolean(data.approved);
    var isRejected = toBoolean(data.rejected);

    // If rejected, show the rejected UI (admin sets role back to "student" on reject, so check rejected first)
    if (isRejected) {
      toggleRejectedActions(true);
      setStatusChip('rejected', 'Not Approved');
      setPendingMessage('Your request was not approved yet. You can request another review below.');
      return;
    }

    // Allow teacher_pending, professor, and teacher roles (belong on this page)
    if (role !== 'teacher' && role !== 'professor' && role !== 'teacher_pending') {
      window.location.href = 'landingPage.html';
      return;
    }

    if (isApproved) {
      toggleRejectedActions(false);
      setStatusChip('approved', 'Approved');
      setPendingMessage('Approved. Redirecting you to the teacher dashboard...');
      window.location.href = 'professor-dashboard.html';
      return;
    }

    toggleRejectedActions(false);
    setStatusChip('pending', 'Pending Approval');
    setPendingMessage('Still pending. Please check again later.');
  }

  async function checkTeacherApproval(user) {
    if (!user) {
      window.location.href = 'login.html';
      return;
    }

    setPendingMessage('Checking your approval status...');
    setStatusChip('pending', 'Pending Approval');

    try {
      var { data: userData, error: userError } = await window.supabase
        .from("user_profiles")
        .select("*")
        .eq("id", user.uid)
        .single();

      if (userError || !userData) {
        setPendingMessage('Your profile was not found. Please sign in again.');
        return;
      }

      applyTeacherStatus(userData);
    } catch (error) {
      console.error('Error checking teacher approval:', error);
      setPendingMessage('Unable to check status right now. Please try again.');
    }
  }

  (async function initializeWithSupabase() {
    try {
      var supabaseClient = window.supabase;
      if (!supabaseClient) {
        console.error("Teacher pending: supabase client not found");
        setPendingMessage("Authentication not available. Please refresh.");
        return;
      }

      if (window.AssemblyLabAuth) {
        window.AssemblyLabAuth.watchForSignOut('login.html');
      }

      var { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();

      if (sessionError || !session || !session.user) {
        window.location.href = 'login.html';
        return;
      }

      var user = {
        uid: session.user.id,
        email: session.user.email || "",
        displayName: session.user.user_metadata?.full_name || session.user.user_metadata?.name || ""
      };

      checkTeacherApproval(user);
    } catch (err) {
      console.error("Teacher pending supabase init error:", err);
      setPendingMessage("Unable to initialize. Please refresh.");
    }
  })();

  if (elements.refreshBtn) {
    elements.refreshBtn.addEventListener('click', function () {
      var supabaseClient = window.supabase;
      if (!supabaseClient) return;
      supabaseClient.auth.getSession().then(function ({ data: { session } }) {
        if (session && session.user) {
          checkTeacherApproval({ uid: session.user.id, email: session.user.email });
        }
      });
    });
  }

  if (elements.signOutBtn) {
    elements.signOutBtn.addEventListener('click', async function () {
      elements.signOutBtn.disabled = true;
      try {
        if (!window.AssemblyLabAuth) throw new Error('Authentication is unavailable.');
        await window.AssemblyLabAuth.signOut({ redirectTo: 'landingPage.html' });
      } catch (error) {
        console.error('Sign out error:', error);
        setPendingMessage('Sign out failed. Your session is still active. Please try again.');
        elements.signOutBtn.disabled = false;
      }
    });
  }

  if (elements.reapplyBtn) {
    elements.reapplyBtn.addEventListener('click', function () {
      var supabaseClient = window.supabase;
      if (!supabaseClient) return;

      supabaseClient.auth.getSession().then(function ({ data: { session } }) {
        if (!session || !session.user) {
          window.location.href = 'login.html';
          return;
        }

        elements.reapplyBtn.disabled = true;
        setPendingMessage('Submitting your request for another review...');

        fetch((window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.apiBase || "") + "/api/request-teacher-role", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + session.access_token
          }
        })
        .then(function (response) {
          return response.json().then(function (result) {
            if (!response.ok) {
              throw new Error(result.error || "Failed to submit request");
            }
            return result;
          });
        })
        .then(function (result) {
          setPendingMessage('Re-review request sent. Your account is back in the admin queue.');
          setStatusChip('pending', 'Pending Approval');
          toggleRejectedActions(false);
        })
        .catch(function (error) {
          setPendingMessage('Unable to submit re-review request: ' + (error.message || 'Unknown error'));
        })
        .finally(function () {
          elements.reapplyBtn.disabled = false;
        });
      });
    });
  }

  if (elements.registerAgainBtn) {
    elements.registerAgainBtn.addEventListener('click', async function () {
      elements.registerAgainBtn.disabled = true;
      try {
        if (!window.AssemblyLabAuth) throw new Error('Authentication is unavailable.');
        await window.AssemblyLabAuth.signOut({ redirectTo: 'register.html' });
      } catch (error) {
        console.error('Sign out before registration error:', error);
        setPendingMessage('Unable to end your current session. Please try again.');
        elements.registerAgainBtn.disabled = false;
      }
    });
  }

  if (elements.continueAsStudentBtn) {
    elements.continueAsStudentBtn.addEventListener('click', function () {
      // Set localStorage to indicate student role and redirect to student dashboard
      localStorage.setItem('userRole', 'student');
      window.location.href = 'student-dashboard.html';
    });
  }
})();
