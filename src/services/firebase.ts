import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  Auth,
} from 'firebase/auth';
import { getDatabase, Database } from 'firebase/database';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string | null;
  photoURL: string | null;
  isDemo: boolean;
}

const DEMO_USER_STORAGE_KEY = 'blitz_soccer_demo_user_v1';

const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  databaseURL: env.VITE_FIREBASE_DATABASE_URL as string | undefined,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const isFirebaseAuthConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    !firebaseConfig.apiKey.includes('your_api_key')
);

export const isFirebaseDbConfigured = Boolean(
  isFirebaseAuthConfigured &&
    firebaseConfig.databaseURL &&
    !firebaseConfig.databaseURL.includes('your_project_id')
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Database | null = null;

if (isFirebaseAuthConfigured) {
  try {
    app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);
    if (isFirebaseDbConfigured) {
      db = getDatabase(app);
    }
  } catch (err) {
    console.warn('[BlitzSoccer] Firebase init fallback to local demo mode:', err);
  }
}

export function getFirebaseDb(): Database | null {
  return db;
}

function createDemoAvatarDataUrl(initial: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2563eb"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient></defs><rect width="64" height="64" rx="32" fill="url(#g)"/><text x="32" y="40" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="26" font-weight="800">${initial}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function loadDemoUser(): UserProfile | null {
  try {
    const raw = window.localStorage.getItem(DEMO_USER_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as UserProfile;
  } catch {
    // Ignore storage error
  }
  return null;
}

const demoListeners = new Set<(user: UserProfile | null) => void>();

function notifyDemoListeners(user: UserProfile | null): void {
  for (const cb of demoListeners) cb(user);
}

export function subscribeAuth(callback: (user: UserProfile | null) => void): () => void {
  if (auth) {
    return onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        callback(null);
      } else {
        callback({
          uid: fbUser.uid,
          displayName: fbUser.displayName || '블리츠 플레이어',
          email: fbUser.email,
          photoURL: fbUser.photoURL,
          isDemo: false,
        });
      }
    });
  }

  demoListeners.add(callback);
  callback(loadDemoUser());
  return () => {
    demoListeners.delete(callback);
  };
}

export async function signInWithGoogle(customDemoName?: string): Promise<UserProfile> {
  if (auth) {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    return {
      uid: result.user.uid,
      displayName: result.user.displayName || '블리츠 플레이어',
      email: result.user.email,
      photoURL: result.user.photoURL,
      isDemo: false,
    };
  }

  // Safe local demo/guest Google sign-in fallback when Firebase .env keys are not yet configured
  const name = (customDemoName || '블리츠 감독').trim().slice(0, 12) || '블리츠 감독';
  const uid = `demo-${Math.random().toString(36).slice(2, 8)}`;
  const profile: UserProfile = {
    uid,
    displayName: name,
    email: 'demo@blitzsoccer.local',
    photoURL: createDemoAvatarDataUrl(name.charAt(0).toUpperCase()),
    isDemo: true,
  };
  try {
    window.localStorage.setItem(DEMO_USER_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage error
  }
  notifyDemoListeners(profile);
  return profile;
}

export async function signOutGoogle(): Promise<void> {
  if (auth) {
    await signOut(auth);
    return;
  }
  try {
    window.localStorage.removeItem(DEMO_USER_STORAGE_KEY);
  } catch {
    // Ignore
  }
  notifyDemoListeners(null);
}
