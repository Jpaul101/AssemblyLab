// Shared profile modal logic centralized so modal behavior is consistent across pages.
// This file provides globals used by the app: currentDashboardUser, openProfileModal(),
// closeProfileModal(), saveProfileChanges(), clearProfilePhoto(), handleProfilePhotoUpload(),
// syncProfileUI(), and uploadPendingProfilePhoto().

var currentDashboardUser = null;
var pendingProfilePhotoFile = null;
var pendingProfilePhotoPreviewUrl = "";

function getDashboardProfileCacheKey(uid) {
  return "dashboardProfileCache_" + uid;
}

function readDashboardProfileCache(uid) {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(getDashboardProfileCacheKey(uid));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn("Failed to read cached dashboard profile:", e);
    return null;
  }
}

function writeDashboardProfileCache(userData) {
  if (!userData || !userData.uid) return;
  const cacheData = {
    uid: userData.uid,
    firstname: userData.firstname || "",
    lastname: userData.lastname || "",
    email: userData.email || "",
    role: userData.role || "student",
    profilePhotoDataUrl: userData.profilePhotoDataUrl || "",
    profilePhotoUrl: userData.profilePhotoUrl || "",
    profilePhotoPath: userData.profilePhotoPath || ""
  };
  try {
    localStorage.setItem(getDashboardProfileCacheKey(userData.uid), JSON.stringify(cacheData));
  } catch (e) {
    console.warn("Failed to write cached dashboard profile:", e);
  }
}

function getAuthFirstName(user) {
  const displayName = (user && user.displayName ? user.displayName : "").trim();
  if (displayName) return displayName.split(/\s+/)[0];
  const emailPrefix = ((user && user.email ? user.email : "").split("@")[0] || "").trim();
  return emailPrefix || "there";
}

function clearPendingProfilePhotoPreview() {
  if (pendingProfilePhotoPreviewUrl) {
    URL.revokeObjectURL(pendingProfilePhotoPreviewUrl);
    pendingProfilePhotoPreviewUrl = "";
  }
}

function getDisplayName(userData) {
  return [userData.firstname, userData.lastname].filter(Boolean).join(" ").trim();
}

function getInitials(firstname, lastname) {
  const first = (firstname || "").trim().charAt(0);
  const last = (lastname || "").trim().charAt(0);
  return (first + last).toUpperCase() || "U";
}

function getAvatarFallback(userData) {
  const initials = getInitials(userData.firstname, userData.lastname);
  if (initials !== "U") return initials;
  const emailPrefix = (userData.email || "").split("@")[0].trim();
  return (emailPrefix.charAt(0) || "U").toUpperCase();
}

function renderAvatar(target, userData) {
  if (!target) return;
  const photo = userData.profilePhotoPreviewUrl || userData.profilePhotoUrl || userData.profilePhotoDataUrl || "";
  target.style.backgroundImage = photo ? "url('" + photo + "')" : "none";
  target.textContent = photo ? "" : getAvatarFallback(userData);
  target.dataset.hasPhoto = photo ? "true" : "false";
}

function syncProfileUI(userData) {
  if (!userData) return;
  const isProfessor = (userData.role === "professor" || userData.role === "teacher");
  const fullName = getDisplayName(userData) || (isProfessor ? "Professor User" : "Student User");
  const role = userData.role || "student";
  if (typeof setText === 'function') {
    setText("sidebarProfileName", fullName);
    setText("sidebarProfileSub", isProfessor ? "Professor workspace" : "Student workspace");
    setText("profilePreviewName", fullName);
    setText("profilePreviewSub", role);
    setText("profileRole", role);
  }

  const sidebarAvatar = document.getElementById("sidebarAvatar");
  const profileAvatar = document.getElementById("profileAvatar");
  renderAvatar(sidebarAvatar, userData);
  renderAvatar(profileAvatar, userData);

  const firstNameField = document.getElementById("profileFirstName");
  const lastNameField = document.getElementById("profileLastName");
  const emailField = document.getElementById("profileEmail");
  const photoInput = document.getElementById("profilePhotoInput");

  if (firstNameField) firstNameField.value = userData.firstname || "";
  if (lastNameField) lastNameField.value = userData.lastname || "";
  if (emailField) emailField.value = userData.email || "";
  if (photoInput) photoInput.value = "";
}

function openProfileModal() {
  const overlay = document.getElementById("profileOverlay");
  if (!overlay) return;
  overlay.classList.add("show");
  if (currentDashboardUser) syncProfileUI(currentDashboardUser);
}

function closeProfileModal() {
  const overlay = document.getElementById("profileOverlay");
  if (!overlay) return;
  overlay.classList.remove("show");
}

function fileToCompressedDataUrl(file, maxSize, quality) {
  return new Promise(function(resolve, reject) {
    const reader = new FileReader();
    reader.onload = function() {
      const img = new Image();
      img.onload = function() {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        if (width > height && width > maxSize) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else if (height >= width && height > maxSize) {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = function() { reject(new Error("Invalid image file.")); };
      img.src = reader.result;
    };
    reader.onerror = function() { reject(new Error("Could not read image file.")); };
    reader.readAsDataURL(file);
  });
}

function uploadPendingProfilePhoto() {
  if (!pendingProfilePhotoFile || !currentDashboardUser) return Promise.resolve();
  return fileToCompressedDataUrl(pendingProfilePhotoFile, 320, 0.78)
    .then(function(dataUrl) {
      if (!dataUrl || dataUrl.length > 900000) throw new Error("Image is still too large after compression.");
      currentDashboardUser.profilePhotoDataUrl = dataUrl;
      currentDashboardUser.profilePhotoUrl = "";
      currentDashboardUser.profilePhotoPath = "";
      currentDashboardUser.profilePhotoPreviewUrl = "";
      pendingProfilePhotoFile = null;
      clearPendingProfilePhotoPreview();
    });
}

function saveProfileChanges() {
  if (!currentDashboardUser || !currentDashboardUser.uid) return;
  const firstname = document.getElementById("profileFirstName")?.value.trim() || "";
  const lastname = document.getElementById("profileLastName")?.value.trim() || "";
  if (!firstname || !lastname) { alert("Please enter both first and last name."); return; }
  uploadPendingProfilePhoto()
    .then(function() {
      const updateData = { firstname: firstname, lastname: lastname, updatedAt: new Date() };
      if (currentDashboardUser.profilePhotoDataUrl) updateData.profilePhotoDataUrl = currentDashboardUser.profilePhotoDataUrl;
      else updateData.profilePhotoDataUrl = firebase.firestore.FieldValue.delete();
      updateData.profilePhotoUrl = firebase.firestore.FieldValue.delete();
      updateData.profilePhotoPath = firebase.firestore.FieldValue.delete();
      return firebase.firestore().collection("users").doc(currentDashboardUser.uid).update(updateData);
    })
    .then(function() {
      currentDashboardUser.firstname = firstname;
      currentDashboardUser.lastname = lastname;
      currentDashboardUser.profilePhotoPreviewUrl = "";
      writeDashboardProfileCache(currentDashboardUser);
      syncProfileUI(currentDashboardUser);
      if (typeof setText === 'function') setText("welcomeName", "Welcome back, " + firstname);
      closeProfileModal();
    })
    .catch(function(error) {
      console.error("Failed to save profile:", error);
      alert("Could not save profile changes. Please try again.");
    });
}

function clearProfilePhoto() {
  if (!currentDashboardUser) return;
  pendingProfilePhotoFile = null;
  clearPendingProfilePhotoPreview();
  currentDashboardUser.profilePhotoPreviewUrl = "";
  firebase.firestore().collection("users").doc(currentDashboardUser.uid).update({
    profilePhotoDataUrl: firebase.firestore.FieldValue.delete(),
    profilePhotoUrl: firebase.firestore.FieldValue.delete(),
    profilePhotoPath: firebase.firestore.FieldValue.delete(),
    updatedAt: new Date()
  })
    .then(function() {
      currentDashboardUser.profilePhotoDataUrl = "";
      currentDashboardUser.profilePhotoUrl = "";
      currentDashboardUser.profilePhotoPath = "";
      writeDashboardProfileCache(currentDashboardUser);
      syncProfileUI(currentDashboardUser);
    })
    .catch(function(error) {
      console.error("Failed to clear profile photo:", error);
      alert("Could not remove the profile photo. Please try again.");
    });
}

function handleProfilePhotoUpload(file) {
  if (!file || !currentDashboardUser) return;
  if (!file.type || !file.type.startsWith("image/")) { alert("Please choose an image file."); return; }
  pendingProfilePhotoFile = file;
  clearPendingProfilePhotoPreview();
  pendingProfilePhotoPreviewUrl = URL.createObjectURL(file);
  currentDashboardUser.profilePhotoPreviewUrl = pendingProfilePhotoPreviewUrl;
  syncProfileUI(currentDashboardUser);
}

document.addEventListener('DOMContentLoaded', function() {
  const photoInput = document.getElementById('profilePhotoInput');
  if (photoInput) photoInput.onchange = function() { const f = photoInput.files && photoInput.files[0]; handleProfilePhotoUpload(f); };
});

// Expose compatibility globals for other scripts that referenced the functions
window.uploadPendingProfilePhotoShared = uploadPendingProfilePhoto;
window.writeDashboardProfileCache = writeDashboardProfileCache;
window.readDashboardProfileCache = readDashboardProfileCache;
