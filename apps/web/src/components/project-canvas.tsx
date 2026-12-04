"use client";

import {
  type DeploymentStatus,
  IN_PROGRESS_DEPLOYMENT_STATUSES,
  type ProjectDetail,
  type Service,
} from "@lift/shared";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CanvasLines } from "@/components/canvas-lines";
import { DatabasesSection } from "@/components/databases-section";
import { ServiceCard } from "@/components/service-card";
import { STATUS_STYLES } from "@/components/status-badge";

const inProgress = (status: DeploymentStatus | undefined) =>
  status !== undefined && (IN_PROGRESS_DEPLOYMENT_STATUSES as readonly string[]).includes(status);

/** "web is now Active": what a screen reader hears when a service's status changes. */
function useStatusAnnouncement(services: Service[]): string {
  const previous = useRef<Map<string, DeploymentStatus | null> | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const now = new Map(services.map((s) => [s.id, s.latestDeployment?.status ?? null]));
    const before = previous.current;
    previous.current = now;
    if (!before) return;
    const changes = services.flatMap((service) => {
      const status = now.get(service.id);
      return status && before.has(service.id) && before.get(service.id) !== status
        ? [`${service.name} is now ${STATUS_STYLES[status].label}`]
        : [];
    });
    if (changes.length > 0) setMessage(changes.join(". "));
  }, [services]);
  return message;
}

/**
 * The project canvas (FE-06, docs/prd/02-frontend.md): services and databases as cards on a dotted
 * grid, services first, with a line from each service to the database whose connection string it
 * gets. Statuses stay live through the project stream (the page's useProjectEvents), and a card
 * opens the service panel (`?service=`), marked as selected while it's open.
 */
export function ProjectCanvas({
  project,
  canDeploy,
}: {
  project: ProjectDetail;
  canDeploy: boolean;
}) {
  const params = useSearchParams();
  const selected = params.get("service");
  const { services, databases, connections } = project;
  const live = useMemo(
    () =>
      services
        .filter((service) => inProgress(service.latestDeployment?.status))
        .map((service) => service.id)
        .join(","),
    [services],
  );
  // The services that are up: only their links carry a moving satellite.
  const running = useMemo(
    () =>
      services
        .filter((service) => service.activeDeploymentId !== null)
        .map((service) => service.id)
        .join(","),
    [services],
  );
  const usedBy = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const link of connections) counts[link.databaseId] = (counts[link.databaseId] ?? 0) + 1;
    return counts;
  }, [connections]);
  const announcement = useStatusAnnouncement(services);
  const now = Date.now();

  return (
    <div className="star-map relative p-4 sm:p-6">
      <CanvasLines connections={connections} live={live} running={running} />
      <div className="relative grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)] md:gap-x-16">
        <section aria-labelledby="services-heading" className="flex flex-col gap-3">
          <h2
            id="services-heading"
            className="zone-label font-semibold text-muted-foreground text-xs"
          >
            Services
          </h2>
          <ul className="flex flex-col gap-4">
            {services.map((service) => (
              <li key={service.id}>
                <ServiceCard
                  service={service}
                  selected={service.id === selected}
                  canDeploy={canDeploy}
                  now={now}
                />
              </li>
            ))}
          </ul>
        </section>
        <DatabasesSection
          projectId={project.id}
          databases={databases}
          canEdit={canDeploy}
          usedBy={usedBy}
        />
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
