import type { Metadata } from "next";
import { ProjectUsageView } from "@/components/project-usage";

export const metadata: Metadata = { title: "Usage · Lift" };

export default async function ProjectUsagePage({ params }: PageProps<"/p/[projectId]/usage">) {
  const { projectId } = await params;
  return <ProjectUsageView projectId={projectId} />;
}
