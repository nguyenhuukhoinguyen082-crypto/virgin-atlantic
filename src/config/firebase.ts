import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { BotConfig } from './env.js';

let firestoreInstance: Firestore | null = null;

export function initFirebase(config: BotConfig): Firestore {
  if (firestoreInstance) {
    return firestoreInstance;
  }

  if (getApps().length === 0) {
    initializeApp({
      credential: cert({
        projectId: config.firebase.projectId,
        clientEmail: config.firebase.clientEmail,
        privateKey: config.firebase.privateKey,
      }),
    });
  }

  firestoreInstance = getFirestore();
  return firestoreInstance;
}
