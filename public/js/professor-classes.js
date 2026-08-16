let currentClassId = null;
const db = firebase.firestore();

function generateJoinCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  }
  return code;
}

function showCreateClassModal() {
  document.getElementById("createClassModal").classList.add("show");
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.remove("show");
}

function switchClassTab(tabName) {
  document.querySelectorAll(".tab-content").forEach(el => el.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach(el => el.classList.remove("active"));
  
  document.getElementById(tabName + "Tab").classList.add("active");
  event.target.classList.add("active");
}

function saveNewClass() {
  const name = document.getElementById("className").value;
  const code = document.getElementById("classCode").value;
  const desc = document.getElementById("classDesc").value;

  if (!name || !code) {
    alert("Please fill in all required fields.");
    return;
  }

  const userId = firebase.auth().currentUser.uid;

  db.collection("professors").doc(userId).collection("classes").add({
    name: name,
    code: code,
    description: desc,
    createdAt: new Date(),
    studentCount: 0
  })
  .then(() => {
    alert("Class created successfully!");
    closeModal("createClassModal");
    document.getElementById("className").value = "";
    document.getElementById("classCode").value = "";
    document.getElementById("classDesc").value = "";
    loadClasses();
  })
  .catch(err => {
    alert("Error creating class: " + err.message);
  });
}

function loadClasses() {
  const userId = firebase.auth().currentUser.uid;
  const classList = document.getElementById("classesList");
  classList.innerHTML = "<p style='text-align: center; color: var(--muted);'>Loading classes...</p>";

  db.collection("professors").doc(userId).collection("classes").get()
    .then(snap => {
      if (snap.empty) {
        classList.innerHTML = "<p style='text-align: center; color: var(--muted);'>No classes yet. Create one to get started.</p>";
        return;
      }

      let html = "";
      snap.forEach(doc => {
        const cls = doc.data();
        html += `
          <article class="class-card" onclick="openClassDetail('${doc.id}', '${cls.name}')">
            <div class="class-badge">${cls.code}</div>
            <h3>${cls.name}</h3>
            <p>${cls.description || "No description"}</p>
            <div class="class-meta">
              <span>${cls.studentCount || 0} students</span>
              <span class="arrow">→</span>
            </div>
          </article>
        `;
      });
      classList.innerHTML = html;
    })
    .catch(err => {
      console.error("Error loading classes:", err);
      classList.innerHTML = "<p style='color: var(--muted);'>Error loading classes.</p>";
    });
}

function openClassDetail(classId, className) {
  currentClassId = classId;
  document.getElementById("classTitle").innerText = className;
  document.getElementById("classDetailModal").classList.add("show");
  
  loadStudentsInClass(classId);
  loadQuizzesForAssignment(classId);
  loadClassStats(classId);
}

function loadStudentsInClass(classId) {
  const userId = firebase.auth().currentUser.uid;
  const studentsList = document.getElementById("studentsList");
  studentsList.innerHTML = "<p style='text-align: center; color: var(--muted);'>Loading students...</p>";

  db.collection("professors").doc(userId).collection("classes").doc(classId).collection("students").get()
    .then(snap => {
      if (snap.empty) {
        studentsList.innerHTML = "<p style='text-align: center; color: var(--muted);'>No students enrolled yet.</p>";
        return;
      }

      let html = "";
      snap.forEach(doc => {
        const student = doc.data();
        html += `
          <div class="student-card">
            <p class="student-name">${student.name || "Unknown Student"}</p>
            <span class="student-email">${student.email || "No email"}</span>
          </div>
        `;
      });
      studentsList.innerHTML = html;
    })
    .catch(err => {
      console.error("Error loading students:", err);
      studentsList.innerHTML = "<p style='color: var(--muted);'>Error loading students.</p>";
    });
}

function loadQuizzesForAssignment(classId) {
  const quizList = document.getElementById("quizList");
  quizList.innerHTML = "<p style='text-align: center; color: var(--muted);'>Loading available quizzes...</p>";

  db.collection("quizzes").get()
    .then(snap => {
      if (snap.empty) {
        quizList.innerHTML = "<p style='text-align: center; color: var(--muted);'>No quizzes available yet.</p>";
        return;
      }

      let html = "";
      snap.forEach(doc => {
        const quiz = doc.data();
        html += `
          <div class="quiz-item">
            <div>
              <p class="quiz-name">${quiz.title || "Untitled Quiz"}</p>
              <span class="quiz-type">${quiz.type || "General"}</span>
            </div>
            <button class="btn-assign" onclick="assignQuizToClass('${classId}', '${doc.id}')">Assign</button>
          </div>
        `;
      });
      quizList.innerHTML = html;
    })
    .catch(err => {
      console.error("Error loading quizzes:", err);
      quizList.innerHTML = "<p style='color: var(--muted);'>Error loading quizzes.</p>";
    });
}

function assignQuizToClass(classId, quizId) {
  const userId = firebase.auth().currentUser.uid;
  const joinCode = generateJoinCode();

  db.collection("professors").doc(userId).collection("classes").doc(classId).collection("assignments").add({
    quizId: quizId,
    joinCode: joinCode,
    code: joinCode,
    assignedAt: new Date(),
    dueAt: null
  })
  .then(() => {
    alert("Quiz assigned to class. Join code: " + joinCode);
  })
  .catch(err => {
    alert("Error assigning quiz: " + err.message);
  });
}

function loadClassStats(classId) {
  const userId = firebase.auth().currentUser.uid;

  db.collection("professors").doc(userId).collection("classes").doc(classId).get()
    .then(doc => {
      const cls = doc.data();
      document.getElementById("totalStudents").innerText = cls.studentCount || "0";
      document.getElementById("classAverage").innerText = cls.classAverage || "0%";
      document.getElementById("quizCompletion").innerText = cls.quizCompletion || "0%";
    })
    .catch(err => {
      console.error("Error loading class stats:", err);
    });
}

firebase.auth().onAuthStateChanged(function(user) {
  if (!user) {
    window.location.href = "login.html";
    return;
  }

  const expectedRole = document.body.getAttribute("data-role");
  db.collection("users").doc(user.uid).get()
    .then(doc => {
      if (!doc.exists) throw new Error("User not found");
      
      const role = doc.data().role || "student";
      if (expectedRole && role !== expectedRole) {
        window.location.href = roleRoute(role);
        return;
      }

      loadClasses();
    })
    .catch(err => {
      console.error("Auth error:", err);
      window.location.href = "login.html";
    });
});
