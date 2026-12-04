import { SESSION_COOKIE } from "@lift/shared";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Landing } from "@/components/marketing/landing/landing";

export const metadata: Metadata = {
  title: "Lift · Ground to Orbit",
  description:
    "Connect a GitHub repo. Lift's AI plans the deployment, and your app is live at its own HTTPS address, with live logs, one-click rollback and a team that edits together.",
};

/**
 * A visitor with a session cookie gets the way into the dashboard instead of sign-in and sign-up.
 * Only the cookie's presence is checked, so the page still makes no API call and never flashes the
 * wrong buttons. A session that has ended since lands on /projects, which sends you to sign in.
 */
export default async function HomePage() {
  const signedIn = (await cookies()).has(SESSION_COOKIE);
  return <Landing signedIn={signedIn} />;
}
