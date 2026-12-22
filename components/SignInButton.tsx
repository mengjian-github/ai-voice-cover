"use client";
// The header's sign-in entry point: Shipsite's AccountArea decides whether it
// renders the Google sign-in link (data-shipsite-google-login) or the
// "Sign-in coming soon" state, and the signed-in account menu.
import { AccountArea } from "./AccountArea";

export function SignInButton() {
  return <AccountArea />;
}
