// Remove share_link field from lessons collection
// Usage:
// 1) Install dependencies: npm install firebase-admin
// 2) Set GOOGLE_APPLICATION_CREDENTIALS to your service account JSON path
// 3) Run: node scripts/remove_share_links.js

const admin = require('firebase-admin');

// Initialize with Application Default Credentials (recommended) or service account
if (!admin.apps.length) {
  try {
    admin.initializeApp({ credential: admin.credential.applicationDefault() });
  } catch (e) {
    console.error('Failed to initialize Firebase Admin SDK:', e);
    process.exit(1);
  }
}

const db = admin.firestore();

async function run() {
  const batchSize = 500;
  let lastDoc = null;
  let totalUpdated = 0;

  while (true) {
    let query = db.collection('lessons').orderBy('__name__').limit(batchSize);
    if (lastDoc) query = query.startAfter(lastDoc);

    const snap = await query.get();
    if (snap.empty) break;

    let updatesInBatch = 0;
    const batch = db.batch();

    snap.forEach(doc => {
      const data = doc.data() || {};
      if (Object.prototype.hasOwnProperty.call(data, 'share_link')) {
        batch.update(doc.ref, { share_link: admin.firestore.FieldValue.delete() });
        updatesInBatch += 1;
      }
      lastDoc = doc;
    });

    if (updatesInBatch > 0) {
      await batch.commit();
      totalUpdated += updatesInBatch;
      console.log(`Committed ${updatesInBatch} updates. Total removed: ${totalUpdated}`);
    } else {
      console.log('No share_link fields in this batch.');
    }

    if (snap.size < batchSize) break;
  }

  console.log('Migration finished. Total docs updated:', totalUpdated);
}

run().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
