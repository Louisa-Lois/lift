import type { Metadata } from "next";
import { Landing } from "@/components/marketing/landing/landing";

export const metadata: Metadata = {
  title: "Lift · Ground to Orbit",
  description:
    "Connect a GitHub repo. Lift's AI plans the deployment, and your app is live at its own HTTPS address, with live logs, one-click rollback and a team that edits together.",
};

export default function HomePage() {
  return <Landing />;
}
