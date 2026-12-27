'use strict';

let adminApp = null;

function projectId() {
  return (process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'auditdefense-2cb01').trim();
}

function getAdmin() {
  if (adminApp) return adminApp;
  const admin = require('firebase-admin');
  if (!admin.apps.length) {
    const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
    const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
    if (clientEmail && privateKey) {
      admin.initializeApp({
        credential: admin.credential.cert({ projectId: projectId(), clientEmail, privateKey }),
        projectId: projectId(),
      });
    } else {
      admin.initializeApp({ projectId: projectId() });
    }
  }
  adminApp = admin;
  return adminApp;
}

async function verifyFirebaseUser(idToken) {
  if (!idToken) return null;
  const decoded = await getAdmin().auth().verifyIdToken(idToken);
  return { uid: decoded.uid, email: decoded.email || null };
}

module.exports = { verifyFirebaseUser, getAdmin, projectId };
