"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import {
  browserPopupRedirectResolver, GoogleAuthProvider, inMemoryPersistence,
  initializeAuth, signInWithPopup, signOut,
} from "firebase/auth";

export async function openGooglePopup() {
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
  };
  if (!config.apiKey || !config.authDomain || !config.projectId || !config.appId) {
    throw new Error("Google sign-in is not configured on this site.");
  }
  const app = getApps().length ? getApp() : initializeApp(config);
  const auth = initializeAuth(app, { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  const oauth = new GoogleAuthProvider();
  oauth.setCustomParameters({ prompt: "select_account" });
  const result = await signInWithPopup(auth, oauth);
  try {
    return await result.user.getIdToken();
  } finally {
    await signOut(auth);
  }
}

export function popupErrorMessage(error: unknown): string | null {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  switch (code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request": return null;
    case "auth/popup-blocked": return "Allow popups for this site and try again.";
    case "auth/account-exists-with-different-credential": return "Use the provider you originally signed in with for this email.";
    case "auth/unauthorized-domain": return "This domain needs to be added to Firebase Authentication’s authorized domains.";
    case "auth/operation-not-allowed": return "This provider needs to be enabled in Firebase Authentication.";
    default: return code ? "Could not complete Google sign-in. Please try again." : error instanceof Error ? error.message : "Could not sign in.";
  }
}
