#!/usr/bin/env node
/*
  Firestore → Supabase data migration script
  
  Purpose: Export data from Firestore collections and transform into Postgres tables via Supabase
  
  Environment variables required:
  - GOOGLE_APPLICATION_CREDENTIALS: path to Firebase service account JSON
  - SUPABASE_URL: Supabase project URL
  - SUPABASE_SERVICE_ROLE_KEY: Supabase service role key
  
  Optional:
  - FIREBASE_PROJECT_ID: Firebase project ID (if not in service account)
  - DRY_RUN: Set to "false" to commit data; default is dry-run mode
  
  Usage:
  node migrate_firestore_data.js [--commit]
  
  Default: dry-run (shows what would be migrated, no writes to Supabase)
  With --commit: writes data to Supabase
*/

const admin = require("firebase-admin");
const { createClient } = require("@supabase/supabase-js");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

// Parse arguments
const args = process.argv.slice(2);
const isCommitMode = args.includes("--commit");

// Initialize Firebase
function initFirebase() {
  if (admin.apps.length > 0) return;
  
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (projectId) {
    admin.initializeApp({ projectId });
  } else {
    admin.initializeApp();
  }
}

// Initialize Supabase
function initSupabase() {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  
  if (!supabaseUrl || !supabaseKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  }
  
  return createClient(supabaseUrl, supabaseKey);
}

// Helper: Convert Firebase Timestamp to ISO string
function formatTimestamp(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate().toISOString();
  if (ts instanceof Date) return ts.toISOString();
  return null;
}

// Helper: Generate a UUID-like string (for mapping Firebase UIDs if needed)
function generateUUID() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

// ============================================================================
// MIGRATION LOGIC
// ============================================================================

const migrationStats = {
  userProfiles: 0,
  classes: 0,
  classStudents: 0,
  assignments: 0,
  quizzes: 0,
  quizAttempts: 0,
  lessons: 0,
  lessonAttempts: 0,
  errors: []
};

/**
 * Transform Firestore user doc to user_profiles row
 */
function transformUserProfile(uid, userData) {
  return {
    id: uid,  // Assuming the Supabase Auth user already exists with this UID
    email: userData.email || "",
    firstname: userData.firstname || "",
    lastname: userData.lastname || "",
    role: userData.role || "student",
    profile_photo_url: userData.profilePhotoUrl || userData.profilePhotoPath || null,
    profile_photo_data_url: userData.profilePhotoDataUrl || null,
    approved: userData.approved !== false,
    rejected: userData.rejected === true,
    metadata: {
      displayName: userData.displayName || "",
      ...userData.metadata
    },
    created_at: formatTimestamp(userData.createdAt) || new Date().toISOString(),
    updated_at: formatTimestamp(userData.updatedAt) || new Date().toISOString()
  };
}

/**
 * Transform Firestore class doc to classes row
 */
function transformClass(classId, classData, profId) {
  return {
    id: classId,
    professor_id: profId,
    title: classData.title || classData.name || "Untitled Class",
    description: classData.description || "",
    section: classData.section || "",
    share_code: classData.share_code || classData.shareCode || generateJoinCode(),
    metadata: {
      semester: classData.semester,
      year: classData.year,
      code: classData.code,
      ...classData.metadata
    },
    created_at: formatTimestamp(classData.createdAt || classData.created_at) || new Date().toISOString(),
    updated_at: formatTimestamp(classData.updatedAt || classData.updated_at) || new Date().toISOString()
  };
}

/**
 * Transform Firestore class student doc to class_students row
 */
function transformClassStudent(classId, studentId, studentData) {
  return {
    class_id: classId,
    student_id: studentId,
    role: studentData.role || "student",
    joined_at: formatTimestamp(studentData.joinedAt || studentData.joined_at) || new Date().toISOString(),
    metadata: {
      name: studentData.name || "",
      email: studentData.email || "",
      joinedViaQuiz: studentData.joinedViaQuiz === true,
      ...studentData.metadata
    }
  };
}

/**
 * Transform Firestore assignment doc to assignments row
 */
function transformAssignment(classId, assignmentId, assignmentData) {
  return {
    id: assignmentId,
    class_id: classId,
    quiz_id: assignmentData.quizId || null,
    title: assignmentData.title || "Assignment",
    description: assignmentData.description || "",
    due_date: formatTimestamp(assignmentData.dueAt || assignmentData.due_date),
    join_code: assignmentData.joinCode || assignmentData.code || "",
    metadata: {
      ...assignmentData.metadata
    },
    created_at: formatTimestamp(assignmentData.createdAt || assignmentData.created_at) || new Date().toISOString(),
    updated_at: formatTimestamp(assignmentData.updatedAt || assignmentData.updated_at) || new Date().toISOString()
  };
}

/**
 * Transform Firestore quiz doc to quizzes row
 */
function transformQuiz(quizId, quizData) {
  return {
    id: quizId,
    created_by: quizData.createdBy || "",
    title: quizData.title || "Untitled Quiz",
    description: quizData.description || quizData.subtitle || "",
    type: quizData.type || "General",
    status: quizData.status || "draft",
    share_code: quizData.share_code || quizData.shareCode || null,
    settings: {
      durationMinutes: quizData.durationMinutes || quizData.duration_minutes || 30,
      dueAt: formatTimestamp(quizData.dueAt || quizData.deadline),
      passingScore: quizData.passingScore || 70,
      ...quizData.settings
    },
    // Store questions as JSONB if they're embedded arrays
    questions: Array.isArray(quizData.questions) ? quizData.questions : [],
    created_at: formatTimestamp(quizData.createdAt) || new Date().toISOString(),
    updated_at: formatTimestamp(quizData.updatedAt) || new Date().toISOString()
  };
}

/**
 * Transform Firestore quizAttempt doc to quiz_attempts row
 */
function transformQuizAttempt(attemptId, attemptData) {
  return {
    id: attemptId,
    user_id: attemptData.userId || attemptData.student_id || "",
    quiz_id: attemptData.quizId || attemptData.quiz_id || "",
    class_id: attemptData.classId || attemptData.class_id || null,
    score: attemptData.score !== undefined ? Number(attemptData.score) : null,
    status: attemptData.status || (attemptData.submittedAt ? "submitted" : "in_progress"),
    answers: attemptData.answers || {},
    metadata: {
      userEmail: attemptData.userEmail || attemptData.email || "",
      quizAuthorName: attemptData.quizAuthorName || attemptData.createdByName || "",
      quizAuthorEmail: attemptData.quizAuthorEmail || attemptData.createdByEmail || "",
      ...attemptData.metadata
    },
    started_at: formatTimestamp(attemptData.startedAt || attemptData.started_at) || new Date().toISOString(),
    finished_at: formatTimestamp(attemptData.submittedAt || attemptData.finished_at),
    created_at: formatTimestamp(attemptData.createdAt || attemptData.created_at) || new Date().toISOString(),
    updated_at: formatTimestamp(attemptData.updatedAt || attemptData.updated_at) || new Date().toISOString()
  };
}

/**
 * Transform Firestore lesson doc to lessons row
 */
function transformLesson(lessonId, lessonData) {
  return {
    id: lessonId,
    created_by: lessonData.created_by || lessonData.createdBy || "",
    title: lessonData.title || "Untitled Lesson",
    description: lessonData.description || "",
    status: lessonData.status || lessonData.is_active ? "published" : "draft",
    share_code: lessonData.share_code || lessonData.shareCode || null,
    content: lessonData.lesson_content || lessonData.content || [],
    metadata: {
      bloomTaxonomy: lessonData.bloom_taxonomy || {},
      ...lessonData.metadata
    },
    created_at: formatTimestamp(lessonData.created_at || lessonData.createdAt) || new Date().toISOString(),
    updated_at: formatTimestamp(lessonData.updated_at || lessonData.updatedAt) || new Date().toISOString()
  };
}

/**
 * Transform Firestore lessonAttempt doc to lesson_attempts row
 */
function transformLessonAttempt(attemptId, attemptData) {
  return {
    id: attemptId,
    lesson_id: attemptData.lesson_id || attemptData.lessonId || "",
    user_id: attemptData.student_id || attemptData.userId || attemptData.user_id || "",
    status: attemptData.status || "in_progress",
    score: attemptData.score !== undefined ? Number(attemptData.score) : null,
    answers: attemptData.answers || {},
    metadata: {
      ...attemptData.metadata
    },
    started_at: formatTimestamp(attemptData.started_at || attemptData.startedAt) || new Date().toISOString(),
    finished_at: formatTimestamp(attemptData.completed_at || attemptData.finished_at),
    created_at: formatTimestamp(attemptData.created_at || attemptData.createdAt) || new Date().toISOString(),
    updated_at: formatTimestamp(attemptData.updated_at || attemptData.updatedAt) || new Date().toISOString()
  };
}

/**
 * Helper: Generate a join code
 */
function generateJoinCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

/**
 * Migrate users collection
 */
async function migrateUsers(firebaseDb, supabase) {
  console.log("\n[USERS] Starting user migration...");
  const usersSnap = await firebaseDb.collection("users").get();
  
  if (usersSnap.empty) {
    console.log("[USERS] No users found in Firestore");
    return;
  }

  const rows = [];
  usersSnap.forEach(doc => {
    try {
      const row = transformUserProfile(doc.id, doc.data());
      rows.push(row);
    } catch (err) {
      migrationStats.errors.push(`User ${doc.id}: ${err.message}`);
    }
  });

  console.log(`[USERS] Prepared ${rows.length} user profiles for migration`);

  if (isCommitMode && rows.length > 0) {
    const { error } = await supabase
      .from("user_profiles")
      .upsert(rows, { onConflict: "id" });
    
    if (error) {
      migrationStats.errors.push(`Users insert error: ${error.message}`);
      console.error("[USERS] ERROR:", error);
    } else {
      migrationStats.userProfiles = rows.length;
      console.log(`[USERS] ✓ Inserted ${rows.length} user profiles into Supabase`);
    }
  } else if (rows.length > 0) {
    console.log(`[USERS] [DRY-RUN] Would insert ${rows.length} rows`);
    console.log("[USERS] First row:", JSON.stringify(rows[0], null, 2));
  }
}

/**
 * Migrate professors/{profId}/classes and related subcollections
 */
async function migrateClasses(firebaseDb, supabase) {
  console.log("\n[CLASSES] Starting classes migration...");
  const professorsSnap = await firebaseDb.collection("professors").get();
  
  if (professorsSnap.empty) {
    console.log("[CLASSES] No professors found");
    return;
  }

  const classesRows = [];
  const classStudentsRows = [];
  const assignmentsRows = [];

  for (const profDoc of professorsSnap.docs) {
    const profId = profDoc.id;
    console.log(`[CLASSES] Processing professor ${profId}...`);

    const classesSnap = await profDoc.ref.collection("classes").get();
    for (const classDoc of classesSnap.docs) {
      const classId = classDoc.id;
      const classData = classDoc.data();

      try {
        classesRows.push(transformClass(classId, classData, profId));

        // Migrate class students
        const studentsSnap = await classDoc.ref.collection("students").get();
        studentsSnap.forEach(studentDoc => {
          try {
            classStudentsRows.push(
              transformClassStudent(classId, studentDoc.id, studentDoc.data())
            );
          } catch (err) {
            migrationStats.errors.push(`Class student ${classId}/${studentDoc.id}: ${err.message}`);
          }
        });

        // Migrate assignments
        const assignmentsSnap = await classDoc.ref.collection("assignments").get();
        assignmentsSnap.forEach(assignmentDoc => {
          try {
            assignmentsRows.push(
              transformAssignment(classId, assignmentDoc.id, assignmentDoc.data())
            );
          } catch (err) {
            migrationStats.errors.push(`Assignment ${classId}/${assignmentDoc.id}: ${err.message}`);
          }
        });
      } catch (err) {
        migrationStats.errors.push(`Class ${classId}: ${err.message}`);
      }
    }
  }

  console.log(`[CLASSES] Prepared ${classesRows.length} classes, ${classStudentsRows.length} students, ${assignmentsRows.length} assignments`);

  if (isCommitMode) {
    if (classesRows.length > 0) {
      const { error } = await supabase.from("classes").upsert(classesRows, { onConflict: "id" });
      if (error) {
        migrationStats.errors.push(`Classes insert error: ${error.message}`);
        console.error("[CLASSES] ERROR:", error);
      } else {
        migrationStats.classes = classesRows.length;
        console.log(`[CLASSES] ✓ Inserted ${classesRows.length} classes`);
      }
    }

    if (classStudentsRows.length > 0) {
      const { error } = await supabase.from("class_students").upsert(classStudentsRows, { onConflict: "class_id,student_id" });
      if (error) {
        migrationStats.errors.push(`Class students insert error: ${error.message}`);
        console.error("[CLASS_STUDENTS] ERROR:", error);
      } else {
        migrationStats.classStudents = classStudentsRows.length;
        console.log(`[CLASS_STUDENTS] ✓ Inserted ${classStudentsRows.length} class students`);
      }
    }

    if (assignmentsRows.length > 0) {
      const { error } = await supabase.from("assignments").upsert(assignmentsRows, { onConflict: "id" });
      if (error) {
        migrationStats.errors.push(`Assignments insert error: ${error.message}`);
        console.error("[ASSIGNMENTS] ERROR:", error);
      } else {
        migrationStats.assignments = assignmentsRows.length;
        console.log(`[ASSIGNMENTS] ✓ Inserted ${assignmentsRows.length} assignments`);
      }
    }
  } else {
    if (classesRows.length > 0) console.log(`[CLASSES] [DRY-RUN] Would insert ${classesRows.length} classes`);
    if (classStudentsRows.length > 0) console.log(`[CLASS_STUDENTS] [DRY-RUN] Would insert ${classStudentsRows.length} class students`);
    if (assignmentsRows.length > 0) console.log(`[ASSIGNMENTS] [DRY-RUN] Would insert ${assignmentsRows.length} assignments`);
  }
}

/**
 * Migrate quizzes collection
 */
async function migrateQuizzes(firebaseDb, supabase) {
  console.log("\n[QUIZZES] Starting quizzes migration...");
  const quizzesSnap = await firebaseDb.collection("quizzes").get();
  
  if (quizzesSnap.empty) {
    console.log("[QUIZZES] No quizzes found");
    return;
  }

  const rows = [];
  quizzesSnap.forEach(doc => {
    try {
      rows.push(transformQuiz(doc.id, doc.data()));
    } catch (err) {
      migrationStats.errors.push(`Quiz ${doc.id}: ${err.message}`);
    }
  });

  console.log(`[QUIZZES] Prepared ${rows.length} quizzes`);

  if (isCommitMode && rows.length > 0) {
    const { error } = await supabase.from("quizzes").upsert(rows, { onConflict: "id" });
    if (error) {
      migrationStats.errors.push(`Quizzes insert error: ${error.message}`);
      console.error("[QUIZZES] ERROR:", error);
    } else {
      migrationStats.quizzes = rows.length;
      console.log(`[QUIZZES] ✓ Inserted ${rows.length} quizzes`);
    }
  } else if (rows.length > 0) {
    console.log(`[QUIZZES] [DRY-RUN] Would insert ${rows.length} quizzes`);
  }
}

/**
 * Migrate quizAttempts collection
 */
async function migrateQuizAttempts(firebaseDb, supabase) {
  console.log("\n[QUIZ_ATTEMPTS] Starting quiz attempts migration...");
  const attemptsSnap = await firebaseDb.collection("quizAttempts").get();
  
  if (attemptsSnap.empty) {
    console.log("[QUIZ_ATTEMPTS] No quiz attempts found");
    return;
  }

  const rows = [];
  attemptsSnap.forEach(doc => {
    try {
      rows.push(transformQuizAttempt(doc.id, doc.data()));
    } catch (err) {
      migrationStats.errors.push(`Quiz attempt ${doc.id}: ${err.message}`);
    }
  });

  console.log(`[QUIZ_ATTEMPTS] Prepared ${rows.length} quiz attempts`);

  if (isCommitMode && rows.length > 0) {
    const { error } = await supabase.from("quiz_attempts").upsert(rows, { onConflict: "id" });
    if (error) {
      migrationStats.errors.push(`Quiz attempts insert error: ${error.message}`);
      console.error("[QUIZ_ATTEMPTS] ERROR:", error);
    } else {
      migrationStats.quizAttempts = rows.length;
      console.log(`[QUIZ_ATTEMPTS] ✓ Inserted ${rows.length} quiz attempts`);
    }
  } else if (rows.length > 0) {
    console.log(`[QUIZ_ATTEMPTS] [DRY-RUN] Would insert ${rows.length} quiz attempts`);
  }
}

/**
 * Migrate lessons collection
 */
async function migrateLessons(firebaseDb, supabase) {
  console.log("\n[LESSONS] Starting lessons migration...");
  const lessonsSnap = await firebaseDb.collection("lessons").get();
  
  if (lessonsSnap.empty) {
    console.log("[LESSONS] No lessons found");
    return;
  }

  const rows = [];
  lessonsSnap.forEach(doc => {
    try {
      rows.push(transformLesson(doc.id, doc.data()));
    } catch (err) {
      migrationStats.errors.push(`Lesson ${doc.id}: ${err.message}`);
    }
  });

  console.log(`[LESSONS] Prepared ${rows.length} lessons`);

  if (isCommitMode && rows.length > 0) {
    const { error } = await supabase.from("lessons").upsert(rows, { onConflict: "id" });
    if (error) {
      migrationStats.errors.push(`Lessons insert error: ${error.message}`);
      console.error("[LESSONS] ERROR:", error);
    } else {
      migrationStats.lessons = rows.length;
      console.log(`[LESSONS] ✓ Inserted ${rows.length} lessons`);
    }
  } else if (rows.length > 0) {
    console.log(`[LESSONS] [DRY-RUN] Would insert ${rows.length} lessons`);
  }
}

/**
 * Migrate lessonAttempts collection
 */
async function migrateLessonAttempts(firebaseDb, supabase) {
  console.log("\n[LESSON_ATTEMPTS] Starting lesson attempts migration...");
  const attemptsSnap = await firebaseDb.collection("lessonAttempts").get();
  
  if (attemptsSnap.empty) {
    console.log("[LESSON_ATTEMPTS] No lesson attempts found");
    return;
  }

  const rows = [];
  attemptsSnap.forEach(doc => {
    try {
      rows.push(transformLessonAttempt(doc.id, doc.data()));
    } catch (err) {
      migrationStats.errors.push(`Lesson attempt ${doc.id}: ${err.message}`);
    }
  });

  console.log(`[LESSON_ATTEMPTS] Prepared ${rows.length} lesson attempts`);

  if (isCommitMode && rows.length > 0) {
    const { error } = await supabase.from("lesson_attempts").upsert(rows, { onConflict: "id" });
    if (error) {
      migrationStats.errors.push(`Lesson attempts insert error: ${error.message}`);
      console.error("[LESSON_ATTEMPTS] ERROR:", error);
    } else {
      migrationStats.lessonAttempts = rows.length;
      console.log(`[LESSON_ATTEMPTS] ✓ Inserted ${rows.length} lesson attempts`);
    }
  } else if (rows.length > 0) {
    console.log(`[LESSON_ATTEMPTS] [DRY-RUN] Would insert ${rows.length} lesson attempts`);
  }
}

/**
 * Main migration function
 */
async function runMigration() {
  try {
    console.log("=".repeat(70));
    console.log("FIRESTORE → SUPABASE DATA MIGRATION");
    console.log("=".repeat(70));
    console.log(`Mode: ${isCommitMode ? "COMMIT" : "DRY-RUN"}`);
    console.log("");

    initFirebase();
    const firebaseDb = admin.firestore();
    const supabase = initSupabase();

    // Run migrations in order
    await migrateUsers(firebaseDb, supabase);
    await migrateClasses(firebaseDb, supabase);
    await migrateQuizzes(firebaseDb, supabase);
    await migrateQuizAttempts(firebaseDb, supabase);
    await migrateLessons(firebaseDb, supabase);
    await migrateLessonAttempts(firebaseDb, supabase);

    // Print summary
    console.log("\n" + "=".repeat(70));
    console.log("MIGRATION SUMMARY");
    console.log("=".repeat(70));
    console.log(`User Profiles: ${migrationStats.userProfiles}`);
    console.log(`Classes: ${migrationStats.classes}`);
    console.log(`Class Students: ${migrationStats.classStudents}`);
    console.log(`Assignments: ${migrationStats.assignments}`);
    console.log(`Quizzes: ${migrationStats.quizzes}`);
    console.log(`Quiz Attempts: ${migrationStats.quizAttempts}`);
    console.log(`Lessons: ${migrationStats.lessons}`);
    console.log(`Lesson Attempts: ${migrationStats.lessonAttempts}`);
    console.log(`Errors: ${migrationStats.errors.length}`);

    if (migrationStats.errors.length > 0) {
      console.log("\nErrors encountered:");
      migrationStats.errors.slice(0, 10).forEach(err => console.log(`  - ${err}`));
      if (migrationStats.errors.length > 10) {
        console.log(`  ... and ${migrationStats.errors.length - 10} more`);
      }
    }

    console.log("\n" + "=".repeat(70));
    if (isCommitMode) {
      console.log("✓ Migration COMMITTED to Supabase");
    } else {
      console.log("ℹ This was a DRY-RUN. Use --commit flag to write data.");
    }
    console.log("=".repeat(70));

    process.exit(0);
  } catch (error) {
    console.error("\n[ERROR] Migration failed:", error);
    process.exit(1);
  }
}

// Run the migration
runMigration();
