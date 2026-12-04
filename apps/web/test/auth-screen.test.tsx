import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthScreen } from "@/components/login/auth-screen";
import { api } from "@/lib/api";

// The sign-in and sign-up pages (UI-03): GitHub signs you in for real; email, Google and
// Microsoft are shown but disabled until the API supports them.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("next=/projects"),
}));
vi.mock("@/lib/api", () => ({
  api: { me: vi.fn(), urls: { githubSignIn: () => "/api/v1/auth/github/start" } },
}));

function renderWithQueries(ui: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.mocked(api.me).mockRejectedValue(new Error("401"));
});
afterEach(() => cleanup());

describe("the sign-in page", () => {
  it("signs in with GitHub", () => {
    renderWithQueries(<AuthScreen mode="signin" />);
    const github = screen.getByRole("link", { name: /Continue with GitHub/ });
    expect(github.getAttribute("href")).toBe("/api/v1/auth/github/start");
  });

  it("shows email, Google and Microsoft as coming soon, not usable yet", () => {
    renderWithQueries(<AuthScreen mode="signin" />);
    expect(screen.getByRole("button", { name: /Google/ })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: /Microsoft/ })).toHaveProperty("disabled", true);
    // Inside a disabled fieldset, so they match :disabled
    expect(screen.getByLabelText("Email").matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("Password").matches(":disabled")).toBe(true);
    expect(screen.getByText(/coming soon/)).toBeTruthy();
  });

  it("links to sign-up, keeping where you were heading", () => {
    renderWithQueries(<AuthScreen mode="signin" />);
    const link = screen.getByRole("link", { name: "Create an account" });
    expect(link.getAttribute("href")).toBe("/signup?next=%2Fprojects");
  });

  it("can pause the lift-off and jump between zones", () => {
    renderWithQueries(<AuthScreen mode="signin" />);
    expect(screen.getByRole("button", { name: "Pause the lift-off" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ground", pressed: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Orbit", pressed: false })).toBeTruthy();
  });
});

describe("the sign-up page", () => {
  it("signs up with GitHub and asks for a name", () => {
    renderWithQueries(<AuthScreen mode="signup" />);
    expect(screen.getByRole("link", { name: /Sign up with GitHub/ })).toBeTruthy();
    expect(screen.getByLabelText("Name")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(
      "/login?next=%2Fprojects",
    );
  });
});
