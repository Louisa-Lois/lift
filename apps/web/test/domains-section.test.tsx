import { type Domain, LiftApiError } from "@lift/shared";
import * as fixtures from "@lift/shared/fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DomainsSection } from "@/components/domains-section";
import { api } from "@/lib/api";
import { cleanHostname } from "@/lib/hooks/use-domains";

vi.mock("@/lib/api", () => ({
  api: { domains: { list: vi.fn(), create: vi.fn(), verify: vi.fn(), delete: vi.fn() } },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const service = fixtures.services.web;
const generatedHost = new URL(service.url).hostname;
const generated = fixtures.domains.find((domain) => domain.serviceId === service.id) as Domain;
const custom = (hostname: string, status: Domain["status"], id: string): Domain => ({
  id: id as Domain["id"],
  serviceId: service.id,
  hostname,
  kind: "custom",
  status,
  verifiedAt: status === "active" ? "2026-12-04T06:00:00Z" : null,
  createdAt: "2026-12-04T05:59:00Z",
});
const PENDING = custom("www.example.com", "pending", "dom_aaaaaaaaaaaaaaaaaaaaaaaa");
const LIVE = custom("shop.example.com", "active", "dom_bbbbbbbbbbbbbbbbbbbbbbbb");

function renderSection(canEdit = true) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <DomainsSection service={service} canEdit={canEdit} />
    </QueryClientProvider>,
  );
}

/** A domain's row: the first place its hostname shows (a pending row repeats it in its DNS record). */
const rowOf = async (hostname: string) =>
  (await screen.findAllByText(hostname))[0]?.closest("li") as HTMLElement;

beforeEach(() => {
  vi.mocked(api.domains.list).mockResolvedValue({
    data: [generated, PENDING, LIVE],
    nextCursor: null,
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("a service's domains", () => {
  it("shows Lift's address, a live custom domain, and the DNS record a pending one needs", async () => {
    renderSection();
    expect(within(await rowOf(generatedHost)).getByText("Lift's address")).toBeTruthy();

    const live = await rowOf("shop.example.com");
    expect(within(live).getByText("Live")).toBeTruthy();
    expect(within(live).getByRole("link").getAttribute("href")).toBe("https://shop.example.com");

    const pending = await rowOf("www.example.com");
    expect(within(pending).getByText("Waiting for DNS")).toBeTruthy();
    expect(within(pending).getByText("CNAME")).toBeTruthy();
    expect(within(pending).getByText(generatedHost)).toBeTruthy();
    expect(within(pending).getByRole("button", { name: "Verify" })).toBeTruthy();
  });

  it("adds what you paste as a clean hostname, pending", async () => {
    const added = custom("new.example.com", "pending", "dom_cccccccccccccccccccccccc");
    vi.mocked(api.domains.create).mockResolvedValue(added);
    renderSection();
    fireEvent.change(await screen.findByLabelText("Add a domain"), {
      target: { value: "  https://New.Example.com/path " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add domain" }));
    await waitFor(() =>
      expect(api.domains.create).toHaveBeenCalledWith(service.id, { hostname: "new.example.com" }),
    );
    expect(within(await rowOf("new.example.com")).getByText("Waiting for DNS")).toBeTruthy();
  });

  it("shows the API's reason under the field when a hostname is refused", async () => {
    vi.mocked(api.domains.create).mockRejectedValue(
      new LiftApiError({
        type: "about:blank",
        title: "Invalid request",
        status: 400,
        detail: "app.trylift.dev is Lift's own domain. Use a domain you own.",
        code: "validation_failed",
        fields: { hostname: "app.trylift.dev is Lift's own domain. Use a domain you own." },
      }),
    );
    renderSection();
    fireEvent.change(await screen.findByLabelText("Add a domain"), {
      target: { value: "app.trylift.dev" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add domain" }));
    expect(
      await screen.findByText("app.trylift.dev is Lift's own domain. Use a domain you own."),
    ).toBeTruthy();
  });

  it("says what DNS shows when a domain doesn't point here yet, and goes live once it does", async () => {
    vi.mocked(api.domains.verify)
      .mockRejectedValueOnce(
        new LiftApiError({
          type: "about:blank",
          title: "Conflict",
          status: 409,
          detail: "www.example.com doesn't point at web yet: DNS shows no record yet.",
          code: "conflict",
        }),
      )
      .mockResolvedValueOnce({ ...PENDING, status: "active", verifiedAt: "2026-12-04T06:05:00Z" });
    renderSection();
    const pending = await rowOf("www.example.com");
    fireEvent.click(within(pending).getByRole("button", { name: "Verify" }));
    expect((await within(pending).findByRole("alert")).textContent).toContain(
      "DNS shows no record yet",
    );

    fireEvent.click(within(pending).getByRole("button", { name: "Verify" }));
    expect(await within(await rowOf("www.example.com")).findByText("Live")).toBeTruthy();
    expect(api.domains.verify).toHaveBeenCalledWith(PENDING.id);
  });

  it("removes a custom domain after you confirm", async () => {
    vi.mocked(api.domains.delete).mockResolvedValue(undefined);
    renderSection();
    fireEvent.click(
      within(await rowOf("shop.example.com")).getByRole("button", { name: "Remove" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(api.domains.delete).toHaveBeenCalledWith(LIVE.id));
    await waitFor(() => expect(screen.queryByText("shop.example.com")).toBeNull());
  });

  it("lets viewers see the domains, without changing them", async () => {
    renderSection(false);
    await rowOf("www.example.com");
    expect(screen.queryByLabelText("Add a domain")).toBeNull();
    expect(screen.queryByRole("button", { name: "Verify" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.getByText("Only the project's editors can add domains.")).toBeTruthy();
  });
});

describe("cleanHostname", () => {
  it("turns what people paste into a hostname", () => {
    expect(cleanHostname(" Shop.Example.COM ")).toBe("shop.example.com");
    expect(cleanHostname("https://shop.example.com/")).toBe("shop.example.com");
    expect(cleanHostname("http://shop.example.com/path?x=1")).toBe("shop.example.com");
    expect(cleanHostname("shop.example.com.")).toBe("shop.example.com");
  });
});
