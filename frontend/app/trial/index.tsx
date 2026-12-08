import { Redirect } from "expo-router";

/** The admin-approved trial application is retired: new members get the 7-day free trial when they choose a plan. */
export default function TrialRetired() {
  return <Redirect href="/welcome" />;
}
