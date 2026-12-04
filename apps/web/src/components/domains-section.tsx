"use client";

import { type Domain, isLiftApiError, MAX_CUSTOM_DOMAINS, type Service } from "@lift/shared";
import { ExternalLinkIcon, GlobeIcon, LockIcon, PlusIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CopyButton } from "@/components/copy-button";
import { FormField, fieldAria } from "@/components/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  cleanHostname,
  useAddDomain,
  useDomains,
  useRemoveDomain,
  useVerifyDomain,
} from "@/lib/hooks/use-domains";
import { showProblem } from "@/lib/problems";

/** The record to add at the domain's DNS host: a CNAME to the service's generated hostname. */
function DnsRecord({ hostname, target }: { hostname: string; target: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted/50 p-3 text-xs">
      <p>Add this record where the domain's DNS is managed:</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 font-mono">
        <dt className="text-muted-foreground">Type</dt>
        <dd>CNAME</dd>
        <span />
        <dt className="text-muted-foreground">Name</dt>
        <dd className="truncate">{hostname}</dd>
        <CopyButton value={hostname} label="Copy the name" />
        <dt className="text-muted-foreground">Target</dt>
        <dd className="truncate">{target}</dd>
        <CopyButton value={target} label="Copy the target" />
      </dl>
      <p className="text-muted-foreground">
        If the domain is on Cloudflare, turn its proxy off (DNS only), so Lift can get its
        certificate. Then press Verify; a new record can take a few minutes to show.
      </p>
    </div>
  );
}

function DomainRow({
  domain,
  service,
  generated,
  canEdit,
}: {
  domain: Domain;
  service: Service;
  generated: string;
  canEdit: boolean;
}) {
  const verify = useVerifyDomain(service);
  const remove = useRemoveDomain(service);
  const [dnsProblem, setDnsProblem] = useState<string | null>(null);
  const live = domain.status === "active";
  // Lift's address as the service links it; a custom domain always has its own certificate.
  const url = domain.kind === "generated" ? service.url : `https://${domain.hostname}`;

  function check() {
    setDnsProblem(null);
    verify.mutate(domain.id, {
      onSuccess: () =>
        toast.success(`${domain.hostname} is live. Its certificate follows within a minute.`),
      onError: (error) => {
        if (isLiftApiError(error) && error.status === 409) setDnsProblem(error.detail);
        else showProblem(error);
      },
    });
  }

  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <GlobeIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        {live ? (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1 font-mono text-sm hover:underline"
          >
            <span className="truncate">{domain.hostname}</span>
            <ExternalLinkIcon aria-hidden="true" className="size-3 shrink-0" />
          </a>
        ) : (
          <span className="min-w-0 truncate font-mono text-sm">{domain.hostname}</span>
        )}
        {domain.kind === "generated" ? (
          <Badge variant="outline" className="font-normal">
            Lift's address
          </Badge>
        ) : live ? (
          <Badge variant="outline" className="gap-1 font-normal">
            <LockIcon aria-hidden="true" className="size-3" />
            Live
          </Badge>
        ) : (
          <Badge variant="secondary" className="font-normal">
            Waiting for DNS
          </Badge>
        )}
        {canEdit && domain.kind === "custom" ? (
          <div className="ml-auto flex items-center gap-1">
            {live ? null : (
              <Button size="sm" variant="outline" onClick={check} disabled={verify.isPending}>
                {verify.isPending ? "Checking…" : "Verify"}
              </Button>
            )}
            <ConfirmDialog
              trigger={
                <Button size="sm" variant="ghost">
                  Remove
                </Button>
              }
              title={`Remove ${domain.hostname}?`}
              description={
                live
                  ? `${service.name} stops answering on it: Lift starts the running app again without it. Its DNS record can go too.`
                  : "It isn't live yet, so nothing else changes."
              }
              confirmLabel="Remove"
              pendingLabel="Removing…"
              destructive
              onConfirm={async () => {
                try {
                  await remove.mutateAsync(domain.id);
                  toast.success(`${domain.hostname} was removed.`);
                } catch (error) {
                  showProblem(error);
                  throw error;
                }
              }}
            />
          </div>
        ) : null}
      </div>
      {domain.kind === "custom" && !live ? (
        <DnsRecord hostname={domain.hostname} target={generated} />
      ) : null}
      {dnsProblem ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs"
        >
          {dnsProblem}
        </p>
      ) : null}
    </li>
  );
}

function AddDomainForm({ service, count }: { service: Service; count: number }) {
  const add = useAddDomain(service.id);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();

  function submit(event: FormEvent) {
    event.preventDefault();
    const hostname = cleanHostname(value);
    if (!hostname) return setError("Type a domain, like shop.example.com.");
    setError(undefined);
    add.mutate(hostname, {
      onSuccess: () => {
        setValue("");
        toast.success(`${hostname} added. Point its DNS at ${service.name}, then verify it.`);
      },
      onError: (problem) =>
        showProblem(problem, (field, message) => {
          if (field !== "hostname") return false;
          setError(message);
          return true;
        }),
    });
  }

  if (count >= MAX_CUSTOM_DOMAINS) {
    return (
      <p className="text-muted-foreground text-xs">
        A service can have {MAX_CUSTOM_DOMAINS} custom domains; remove one to add another.
      </p>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <div className="min-w-48 flex-1">
        <FormField id="domain-hostname" label="Add a domain" error={error}>
          <Input
            id="domain-hostname"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="shop.example.com"
            autoComplete="off"
            spellCheck={false}
            {...fieldAria("domain-hostname", error, false)}
          />
        </FormField>
      </div>
      <Button type="submit" variant="outline" disabled={add.isPending || value.trim() === ""}>
        <PlusIcon aria-hidden="true" />
        {add.isPending ? "Adding…" : "Add domain"}
      </Button>
    </form>
  );
}

/**
 * The service's addresses (BE-22): Lift's generated one, and custom domains with the DNS record
 * each needs and a Verify button. Once verified, the running app answers on the domain too,
 * with its own certificate.
 */
export function DomainsSection({ service, canEdit }: { service: Service; canEdit: boolean }) {
  const domains = useDomains(service.id);
  const generated = new URL(service.url).hostname;
  const rows = domains.data?.data ?? [];
  const custom = rows.filter((domain) => domain.kind === "custom").length;

  return (
    <section
      aria-labelledby="domains-heading"
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-col gap-1">
        <h3 id="domains-heading" className="font-medium">
          Domains
        </h3>
        <p className="text-muted-foreground text-xs">
          {service.name} answers on Lift's address, and on any domain you add here, each with its
          own HTTPS certificate.
        </p>
      </div>
      {domains.isPending ? (
        <Skeleton className="h-8 w-full" />
      ) : domains.isError ? (
        <p className="text-destructive text-sm">Lift couldn't load the domains.</p>
      ) : (
        <ul aria-label="Domains" className="flex flex-col divide-y">
          {rows.map((domain) => (
            <DomainRow
              key={domain.id}
              domain={domain}
              service={service}
              generated={generated}
              canEdit={canEdit}
            />
          ))}
        </ul>
      )}
      {canEdit ? (
        <AddDomainForm service={service} count={custom} />
      ) : (
        <p className="text-muted-foreground text-xs">Only the project's editors can add domains.</p>
      )}
    </section>
  );
}
