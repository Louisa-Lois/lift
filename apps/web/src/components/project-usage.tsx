"use client";

import { isLiftApiError, type ProjectUsage } from "@lift/shared";
import Link from "next/link";
import { PageHero } from "@/components/brand/page-hero";
import { EmptyState } from "@/components/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useProjectUsage } from "@/lib/hooks/use-metrics";
import { useProject } from "@/lib/hooks/use-projects";

const hours = (value: number) => (value === 0 ? "0" : value < 0.1 ? "< 0.1" : value.toFixed(1));
const dollars = (value: number) =>
  value === 0 ? "$0.00" : value < 0.01 ? "< $0.01" : `$${value.toFixed(2)}`;
const day = (time: string) =>
  new Date(time).toLocaleDateString([], { day: "numeric", month: "short" });

/** The project's total, big, for the hero. */
function Total({ usage }: { usage: ProjectUsage }) {
  return (
    <dl className="flex gap-8">
      <div className="flex flex-col">
        <dt className="zone-label text-muted-foreground text-xs">Estimated, 7 days</dt>
        <dd className="zone-display text-3xl tabular-nums">
          {dollars(usage.total.estimatedCostUsd)}
        </dd>
      </div>
      <div className="flex flex-col">
        <dt className="zone-label text-muted-foreground text-xs">vCPU-hours</dt>
        <dd className="zone-display text-3xl tabular-nums">{hours(usage.total.vcpuHours)}</dd>
      </div>
      <div className="flex flex-col">
        <dt className="zone-label text-muted-foreground text-xs">GB-hours</dt>
        <dd className="zone-display text-3xl tabular-nums">{hours(usage.total.gbHours)}</dd>
      </div>
    </dl>
  );
}

/**
 * `/p/[projectId]/usage` (docs/prd/02-frontend.md): per service, the vCPU-hours and GB-hours it was
 * given while it ran in the last 7 days, and what that would cost at illustrative prices.
 */
export function ProjectUsageView({ projectId }: { projectId: string }) {
  const project = useProject(projectId);
  const usage = useProjectUsage(projectId);

  if (project.isPending || usage.isPending) {
    return (
      <div className="flex max-w-4xl flex-col gap-6">
        <Skeleton className="h-40 w-full rounded-3xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
    );
  }
  if (project.isError || usage.isError) {
    const error = project.error ?? usage.error;
    return (
      <EmptyState
        pup="confused"
        className="max-w-3xl"
        title={
          isLiftApiError(error) && error.status === 404
            ? "This project doesn't exist, or you aren't a member"
            : "Lift couldn't load this project's usage"
        }
      />
    );
  }

  const data = usage.data;
  const { pricing } = data;
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHero
        kicker={
          <Link href={`/p/${projectId}`} className="hover:underline">
            {project.data.name}
          </Link>
        }
        title="Usage"
        pup="stargazing"
        description={
          <p>
            What each service was given while it ran, {day(data.from)} to {day(data.to)}.
          </p>
        }
      >
        <Total usage={data} />
      </PageHero>

      <div className="shape-pebble overflow-hidden border bg-card text-card-foreground">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Service</TableHead>
              <TableHead className="text-right">vCPU-hours</TableHead>
              <TableHead className="text-right">GB-hours</TableHead>
              <TableHead className="pr-6 text-right">Estimated cost</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.services.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  No services yet.
                </TableCell>
              </TableRow>
            ) : (
              data.services.map((service) => (
                <TableRow key={service.serviceId}>
                  <TableCell className="pl-6 font-medium">
                    <Link
                      href={`/p/${projectId}?service=${service.serviceId}&tab=metrics`}
                      className="hover:underline"
                    >
                      {service.serviceName}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {hours(service.vcpuHours)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {hours(service.gbHours)}
                  </TableCell>
                  <TableCell className="pr-6 text-right tabular-nums">
                    {dollars(service.estimatedCostUsd)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="pl-6 font-medium">Total</TableCell>
              <TableCell className="text-right tabular-nums">
                {hours(data.total.vcpuHours)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{hours(data.total.gbHours)}</TableCell>
              <TableCell className="pr-6 text-right font-medium tabular-nums">
                {dollars(data.total.estimatedCostUsd)}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">
        Illustrative prices: ${pricing.vcpuHourUsd.toFixed(2)} a vCPU-hour and $
        {pricing.gbHourUsd.toFixed(2)} a GB-hour of memory, counted from a service's limits for each
        15 seconds it ran. Lift doesn't bill anyone.
      </p>
    </div>
  );
}
