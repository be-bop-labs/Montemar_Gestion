import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from "firebase/firestore";
import { getClientEnv } from "@/lib/env";

let authEmulatorConnected = false;
let firestoreEmulatorConnected = false;

function canUseFirebaseEmulator(useFirebaseEmulator: boolean): boolean {
  if (!useFirebaseEmulator) {
    return false;
  }
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1") {
      return false;
    }
  }
  return true;
}

export function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }

  const env = getClientEnv();
  return initializeApp(env.firebase);
}

export function getFirebaseAuth(): Auth {
  const app = getFirebaseApp();
  const auth = getAuth(app);
  const env = getClientEnv();

  if (canUseFirebaseEmulator(env.useFirebaseEmulator) && !authEmulatorConnected) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", {
      disableWarnings: true,
    });
    authEmulatorConnected = true;
  }

  return auth;
}

export function getFirestoreDb(): Firestore {
  const app = getFirebaseApp();
  const db = getFirestore(app);
  const env = getClientEnv();

  if (
    canUseFirebaseEmulator(env.useFirebaseEmulator) &&
    !firestoreEmulatorConnected
  ) {
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    firestoreEmulatorConnected = true;
  }

  return db;
}
