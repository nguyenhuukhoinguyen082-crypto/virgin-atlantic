import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
let firestoreInstance = null;
export function initFirebase(config) {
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
