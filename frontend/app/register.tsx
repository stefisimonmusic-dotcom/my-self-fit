import { Redirect } from "expo-router";

/** Password sign-up is retired: new members sign up with a one-time email code. */
export default function RegisterRetired() {
  return <Redirect href="/auth/email" />;
}
