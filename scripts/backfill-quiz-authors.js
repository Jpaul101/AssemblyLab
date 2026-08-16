#!/usr/bin/env node
/*
  One-time migration script:
  Backfill quiz attempt author name fields so UI shows teacher names reliably.

  Default mode is dry-run. Use --commit to write changes.

  Required environment variable:
  - GOOGLE_APPLICATION_CREDENTIALS: absolute path to a Firebase service account JSON

  Optional environment variable:
  - FIREBASE_PROJECT_ID: project id override
*/

const admin = require("firebase-admin");

const args = process.argv.slice(2);
const shouldCommit = args.includes("--commit");
const pageSizeArg = args.find((arg) => arg.startsWith("--page-size="));
const maxDocsArg = args.find((arg) => arg.startsWith("--max-docs="));

const pageSize = Math.max(50, Math.min(500, Number((pageSizeArg || "").split("=")[1] || 200) || 200));
const maxDocs = Math.max(0, Number((maxDocsArg || "").split("=")[1] || 0) || 0);

function looksLikeEmail(value) {
  return /@/.test(String(value || "").trim());
}

function cleanName(value) {
  const name = String(value || "").trim();
  if (!name) return "";
  if (looksLikeEmail(name)) return "";
  return name;
}

function buildFullName(userData) {
  const first = String((userData && userData.firstname) || "").trim();
  const last = String((userData && userData.lastname) || "").trim();
  return [first, last].filter(Boolean).join(" ").trim();
}

function initFirebase() {
  if (admin.apps.length > 0) return;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (projectId) {
    admin.initializeApp({ projectId });
    return;
  }

  admin.initializeApp();
}

async function run() {
  initFirebase();
  const db = admin.firestore();

  const quizCache = new Map();
  const userCache = new Map();

  let scanned = 0;
  let queuedUpdates = 0;
  let appliedUpdates = 0;
  let skipped = 0;
  let lastDoc = null;

  console.log("[Backfill] Starting quiz author backfill...");
  console.log("[Backfill] Mode:", shouldCommit ? "COMMIT" : "DRY-RUN");
  console.log("[Backfill] Page size:", pageSize);
  if (maxDocs > 0) console.log("[Backfill] Max docs:", maxDocs);

  while (true) {
    let query = db.collection("quizAttempts").orderBy(admin.firestore.FieldPath.documentId()).limit(pageSize);
    if (lastDoc) query = query.startAfter(lastDoc.id);

    const snap = await query.get();
    if (snap.empty) break;

    for (const doc of snap.docs) {
      scanned += 1;
      const data = doc.data() || {};

      if (maxDocs > 0 && scanned > maxDocs) {
        console.log("[Backfill] Reached max docs limit.");
        break;
      }

      const existingName = cleanName(data.quizAuthorName) || cleanName(data.createdByName) || cleanName(data.teacherName);
      if (existingName) {
        skipped += 1;
        continue;
      }

      const quizId = String(data.quizId || "").trim();
      if (!quizId) {
        skipped += 1;
        continue;
      }

      if (!quizCache.has(quizId)) {
        const quizDoc = await db.collection("quizzes").doc(quizId).get();
        quizCache.set(quizId, quizDoc.exists ? (quizDoc.data() || {}) : null);
      }

      const quizData = quizCache.get(quizId);
      if (!quizData) {
        skipped += 1;
        continue;
      }

      const ownerUid = String(quizData.createdBy || data.quizAuthorUid || "").trim();

      if (ownerUid && !userCache.has(ownerUid)) {
        const userDoc = await db.collection("users").doc(ownerUid).get();
        userCache.set(ownerUid, userDoc.exists ? (userDoc.data() || {}) : null);
      }

      const ownerData = ownerUid ? (userCache.get(ownerUid) || null) : null;
      const resolvedName =
        cleanName(quizData.createdByName)
        || cleanName(buildFullName(ownerData))
        || "";

      if (!resolvedName) {
        skipped += 1;
        continue;
      }

      const patch = {
        quizAuthorName: resolvedName,
        createdByName: resolvedName
      };

      const resolvedUid = ownerUid || String(data.quizAuthorUid || "").trim();
      if (resolvedUid) patch.quizAuthorUid = resolvedUid;

      const resolvedEmail =
        String(quizData.createdByEmail || "").trim()
        || String((ownerData && ownerData.email) || "").trim()
        || String(data.quizAuthorEmail || "").trim();
      if (resolvedEmail) patch.quizAuthorEmail = resolvedEmail;

      queuedUpdates += 1;

      if (shouldCommit) {
        await doc.ref.set(patch, { merge: true });
        appliedUpdates += 1;
      }

      console.log("[Backfill]", shouldCommit ? "Updated" : "Would update", "attempt", doc.id, "->", resolvedName);
    }

    lastDoc = snap.docs[snap.docs.length - 1];
    if (maxDocs > 0 && scanned >= maxDocs) break;
  }

  console.log("\n[Backfill] Complete");
  console.log("[Backfill] Scanned:", scanned);
  console.log("[Backfill] Candidate updates:", queuedUpdates);
  console.log("[Backfill] Applied updates:", appliedUpdates);
  console.log("[Backfill] Skipped:", skipped);

  if (!shouldCommit) {
    console.log("[Backfill] Dry-run finished. Re-run with --commit to write changes.");
  }
}

run().catch((error) => {
  console.error("[Backfill] Failed:", error && error.message ? error.message : error);
  process.exit(1);
});
