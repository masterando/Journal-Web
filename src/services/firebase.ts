import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { Firestore, getFirestore } from 'firebase/firestore';

export const DEFAULT_NAMED_DATABASE_ID =
  'ai-studio-android-journala-7f30fae4-f01d-4fd6-977d-b951aa69b77e';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

export const firebaseDatabaseId =
  import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim() || DEFAULT_NAMED_DATABASE_ID;

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let initError: string | null = null;

if (isFirebaseConfigured) {
  try {
    app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);
    // Connect to the exact named Firestore database shared with the Android app
    db = getFirestore(app, firebaseDatabaseId);
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Failed to initialize Firebase';
    app = null;
    auth = null;
    db = null;
  }
}

export { app, auth, db, initError };

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  if (!auth) {
    throw new Error(
      initError ||
        'Firebase is not configured yet. Add VITE_FIREBASE_* environment variables to enable Google Sign-In.'
    );
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutFromGoogle(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}
