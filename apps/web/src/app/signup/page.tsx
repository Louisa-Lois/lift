import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthScreen } from "@/components/login/auth-screen";

export const metadata: Metadata = { title: "Create your account · Lift" };

// useSearchParams needs a Suspense boundary, or the static build of this page fails.
export default function SignupPage() {
  return (
    <Suspense>
      <AuthScreen mode="signup" />
    </Suspense>
  );
}
