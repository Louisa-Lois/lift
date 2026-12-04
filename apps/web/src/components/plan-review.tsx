"use client";

import {
  type ApplyPlanBody,
  type ApplyPlanResponse,
  isLiftApiError,
  looksSecret,
  type OnboardingPlan,
  type PlanService,
  type PlanVariable,
} from "@lift/shared";
import {
  AlertTriangleIcon,
  BoxIcon,
  ClipboardPasteIcon,
  DatabaseIcon,
  EyeIcon,
  EyeOffIcon,
  GitBranchIcon,
  KeyRoundIcon,
  RotateCcwIcon,
  WandSparklesIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import { AiMark } from "@/components/atmosphere/ai-mark";
import { ConfidenceMeter, JourneySteps } from "@/components/atmosphere/ai-pieces";
import { AtmoScreen } from "@/components/atmosphere/atmo-screen";
import { Pup } from "@/components/brand/pup";
import { RocketGlyph } from "@/components/brand/rocket-glyph";
import { FormField, fieldAria } from "@/components/form-field";
import { RepoMark } from "@/components/repo-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { parseDotenv } from "@/lib/dotenv";
import { plural } from "@/lib/format";
import { useApplyPlan, usePlan } from "@/lib/hooks/use-plans";
import { useProjects } from "@/lib/hooks/use-projects";
import { showProblem } from "@/lib/problems";
import { cn } from "@/lib/utils";

/** The service's settings as the form holds them: commands as text, the port as typed. */
interface ServiceFields {
  name: string;
  rootDir: string;
  buildCommand: string;
  startCommand: string;
  port: string;
  healthcheckPath: string;
}

const fieldsOf = (service: PlanService): ServiceFields => ({
  name: service.name,
  rootDir: service.rootDir,
  buildCommand: service.buildCommand ?? "",
  startCommand: service.startCommand ?? "",
  port: String(service.port),
  healthcheckPath: service.healthcheckPath,
});

/** How a variable gets its value once the databases are chosen. */
type Filled = "lift" | "default" | "user";

export function filledBy(variable: PlanVariable, databaseOn: boolean): Filled {
  if (variable.source === "generated") return "lift";
  if (variable.source === "database") return databaseOn ? "lift" : "user";
  return variable.source === "default" ? "default" : "user";
}

const validPort = (port: string) =>
  /^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65_535;

/**
 * The apply body from the review screen: only the settings that changed, the databases left on,
 * and the values typed (a `default` only when it was edited). Empty optional values are left out.
 */
export function applyBody(
  plan: OnboardingPlan,
  input: {
    projectId: string | null;
    projectName: string;
    service: ServiceFields;
    databasesOn: boolean[];
    values: Record<string, string>;
  },
): ApplyPlanBody {
  const planned = plan.services[0];
  const databaseOn = input.databasesOn.some(Boolean);
  const service: NonNullable<ApplyPlanBody["service"]> = {};
  if (planned) {
    const { name, rootDir, buildCommand, startCommand, port, healthcheckPath } = input.service;
    if (name.trim() !== planned.name) service.name = name.trim();
    if (rootDir.trim() !== planned.rootDir) service.rootDir = rootDir.trim();
    if ((buildCommand.trim() || null) !== planned.buildCommand) {
      service.buildCommand = buildCommand.trim() || null;
    }
    if ((startCommand.trim() || null) !== planned.startCommand) {
      service.startCommand = startCommand.trim() || null;
    }
    if (Number(port) !== planned.port) service.port = Number(port);
    if (healthcheckPath.trim() !== planned.healthcheckPath) {
      service.healthcheckPath = healthcheckPath.trim();
    }
  }
  const values: ApplyPlanBody["values"] = [];
  for (const variable of plan.variables) {
    const typed = input.values[variable.key]?.trim() ?? "";
    const filled = filledBy(variable, databaseOn);
    if (filled === "lift" || typed === "") continue;
    if (filled === "default" && typed === variable.value) continue;
    values.push({ service: variable.service, key: variable.key, value: typed });
  }
  const projectName = input.projectName.trim();
  return {
    ...(input.projectId ? { projectId: input.projectId } : projectName ? { projectName } : {}),
    ...(Object.keys(service).length > 0 ? { service } : {}),
    databases: plan.databases.filter((_, index) => input.databasesOn[index]).map((db) => db.name),
    values,
  };
}

/** Where to go once the plan is applied: its first deployment, else the project. */
export function landingFor(result: ApplyPlanResponse): string {
  const service = result.project.services.find((candidate) => candidate.id === result.serviceId);
  return service?.latestDeployment
    ? `/p/${result.project.id}/deployments/${service.latestDeployment.id}`
    : `/p/${result.project.id}`;
}

/** /new/plan/[planId] (FE-14), in the Atmosphere (UI-03): the assistant's plan, to edit and approve. */
export function PlanReview({ planId }: { planId: string }) {
  const plan = usePlan(planId);
  if (plan.isPending) {
    return (
      <AtmoScreen className="mx-auto w-full max-w-6xl">
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-5 w-72 rounded-full" />
          <Skeleton className="h-12 w-80 rounded-full" />
          <div className="atmo-card flex items-center gap-6 p-6">
            <Pup pose="thinking" className="w-24 shrink-0" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
          <Skeleton className="h-64 w-full rounded-[2rem]" />
        </div>
      </AtmoScreen>
    );
  }
  if (plan.isError) {
    return (
      <AtmoScreen className="mx-auto w-full max-w-xl">
        <div className="atmo-card flex flex-col items-center gap-3 p-8 text-center">
          <Pup pose="confused" className="w-28" />
          <h1 className="zone-display text-3xl">This plan isn't available</h1>
          <p className="text-muted-foreground">
            {isLiftApiError(plan.error) && plan.error.status === 404
              ? "It doesn't exist, or someone else asked for it."
              : "Lift couldn't load it. Check your connection and try again."}
          </p>
          <Button asChild variant="secondary">
            <Link href="/new">Deploy from GitHub</Link>
          </Button>
        </div>
      </AtmoScreen>
    );
  }
  return <PlanForm plan={plan.data} />;
}

/** "Changed by you", with a way back to Lift's suggestion. */
function Changed({ label, onReset }: { label: string; onReset: () => void }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="changed-chip">Changed by you</span>
      <button
        type="button"
        className="reset-link"
        aria-label={`Reset ${label} to Lift's suggestion`}
        onClick={onReset}
      >
        <RotateCcwIcon aria-hidden="true" className="size-3" />
        Reset to Lift's suggestion
      </button>
    </span>
  );
}

function PlanForm({ plan }: { plan: OnboardingPlan }) {
  const router = useRouter();
  const projectId = useSearchParams().get("project");
  const projects = useProjects();
  const target = projects.data?.data.find((project) => project.id === projectId);
  // Applying a plan to a project that already has Postgres connects that one (plans.ts), so the
  // review says so rather than promising a second database.
  const existingPostgres = target?.databases.find((database) => database.type === "postgres");
  const planned = plan.services[0];
  const [projectName, setProjectName] = useState(plan.repo.name.slice(0, 64));
  const [service, setService] = useState<ServiceFields | null>(planned ? fieldsOf(planned) : null);
  const [databasesOn, setDatabasesOn] = useState(() => plan.databases.map(() => true));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      plan.variables.map((variable) => [
        variable.key,
        variable.source === "default" ? (variable.value ?? "") : "",
      ]),
    ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const apply = useApplyPlan(plan.id);
  const databaseOn = databasesOn.some(Boolean);

  if (!planned || !service) {
    return (
      <AtmoScreen className="mx-auto w-full max-w-xl">
        <p className="atmo-card p-6 text-muted-foreground">This plan has no service to create.</p>
      </AtmoScreen>
    );
  }
  const suggested = fieldsOf(planned);

  const missing = plan.variables.filter(
    (variable) =>
      variable.required &&
      filledBy(variable, databaseOn) !== "lift" &&
      (values[variable.key] ?? "").trim() === "",
  );
  const yours = plan.variables.filter((variable) => filledBy(variable, databaseOn) !== "lift");
  const liftFills = plan.variables.filter((variable) => filledBy(variable, databaseOn) === "lift");
  const requiredYours = yours.filter((variable) => variable.required);
  // What a pasted .env may fill: the values you provide, never Lift's defaults.
  const pasteable = yours.filter((variable) => filledBy(variable, databaseOn) === "user");
  const requiredDone = requiredYours.length - missing.length;
  const serviceReady =
    service.name.trim() !== "" &&
    validPort(service.port) &&
    service.healthcheckPath.trim().startsWith("/") &&
    service.rootDir.trim() !== "";
  const ready = missing.length === 0 && serviceReady && !apply.isPending;

  const setField = (field: keyof ServiceFields, value: string) =>
    setService((current) => (current ? { ...current, [field]: value } : current));

  function approve() {
    if (!service) return;
    setErrors({});
    apply.mutate(
      applyBody(plan, {
        projectId,
        projectName,
        service,
        databasesOn,
        values,
      }),
      {
        onSuccess: (result) => router.push(landingFor(result)),
        onError: (error) =>
          showProblem(error, (field, message) => {
            setErrors((current) => ({ ...current, [field]: message }));
            return true;
          }),
      },
    );
  }

  function pasteDotenv(parsed: Record<string, string>) {
    setValues((current) => {
      const next = { ...current };
      for (const variable of yours) {
        // Only what you provide: a local .env's NODE_ENV=development mustn't replace Lift's default.
        if (filledBy(variable, databaseOn) === "default") continue;
        const value = parsed[variable.key];
        if (value !== undefined) next[variable.key] = value;
      }
      return next;
    });
  }

  const serviceInput = (
    field: keyof ServiceFields,
    label: string,
    options: { hint?: string; placeholder?: string; mono?: boolean } = {},
  ) => {
    const id = `service-${field}`;
    const error = errors[`service.${field}`];
    const changed = service[field].trim() !== suggested[field];
    return (
      <div className="grid gap-1.5" data-changed={changed || undefined}>
        <FormField id={id} label={label} hint={options.hint} error={error}>
          <Input
            id={id}
            value={service[field]}
            placeholder={options.placeholder}
            className={cn("plan-input", options.mono && "font-mono")}
            onChange={(event) => setField(field, event.target.value)}
            {...fieldAria(id, error, Boolean(options.hint))}
          />
        </FormField>
        {changed ? (
          <Changed label={label} onReset={() => setField(field, suggested[field])} />
        ) : null}
      </div>
    );
  };

  const creates = [
    projectId ? null : `the project ${projectName.trim() || plan.repo.name}`,
    `the service ${service.name.trim() || planned.name}`,
    ...plan.databases
      .filter((_, index) => databasesOn[index])
      .map((database) =>
        database.type === "postgres" && existingPostgres
          ? `a link to the project's Postgres ${existingPostgres.name}`
          : `${DB_NAMES[database.type]} ${database.name}`,
      ),
    plan.variables.length > 0 ? plural(plan.variables.length, "variable") : null,
  ].filter((item): item is string => item !== null);

  return (
    <AtmoScreen className="mx-auto w-full max-w-6xl pb-4">
      <header className="flex flex-col gap-4">
        <JourneySteps current={2} />
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <h1 className="zone-display text-4xl sm:text-5xl">Review the plan</h1>
          <p className="flex items-center gap-2 pb-1.5 text-muted-foreground">
            <RepoMark name={plan.repo.name} />
            <span>
              {plan.repo.owner}/
              <span className="font-medium text-foreground">{plan.repo.name}</span> ·{" "}
              {plan.repo.branch} ·{" "}
              <span className="font-mono">{plan.repo.commitSha.slice(0, 7)}</span>
            </span>
          </p>
        </div>
      </header>

      {/* Lift's summary, said by the pup */}
      <section aria-label="Lift's summary" className="flex flex-col gap-4 sm:flex-row sm:items-end">
        <Pup
          pose={plan.confidence === "low" ? "confused" : "standing"}
          className="w-24 shrink-0 self-center sm:w-32 sm:self-end"
        />
        <div className="speech-cloud flex min-w-0 flex-1 flex-col gap-4 p-6 sm:ml-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 font-medium text-sm">
              <AiMark className="size-4" />
              Lift's plan
            </span>
            {plan.framework ? <span className="ai-badge">{plan.framework}</span> : null}
            <ConfidenceMeter confidence={plan.confidence} className="ml-auto" />
          </div>
          <p className="text-lg leading-relaxed">{plan.summary}</p>
          <p className="text-muted-foreground text-sm">{CONFIDENCE_MEANING[plan.confidence]}</p>
          {plan.warnings.length > 0 ? (
            <ul className="flex flex-col gap-2" aria-label="Heads up">
              {plan.warnings.map((warning) => (
                <li key={warning} className="heads-up">
                  <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{warning}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </section>

      <CreatesDiagram
        repo={`${plan.repo.owner}/${plan.repo.name}`}
        branch={plan.repo.branch}
        service={service.name.trim() || planned.name}
        port={service.port}
        databases={plan.databases.map((database, index) => ({
          ...database,
          ...(database.type === "postgres" && existingPostgres
            ? { name: existingPostgres.name, existing: true }
            : {}),
          on: databasesOn[index] ?? false,
        }))}
        variables={plan.variables.length}
      />

      <div className="flex min-w-0 flex-col gap-6">
        <section aria-labelledby="plan-service" className="atmo-card flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <BoxIcon className="size-5 text-primary" aria-hidden="true" />
              <h2 id="plan-service" className="zone-display text-2xl">
                Service
              </h2>
            </div>
            <p className="flex items-start gap-1.5 text-muted-foreground text-sm">
              <AiMark className="mt-0.5 size-3.5" label="Lift's reasoning:" />
              {planned.rationale}
            </p>
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {serviceInput("name", "Name")}
            {serviceInput("rootDir", "Root directory", { mono: true })}
            {serviceInput("buildCommand", "Build command", {
              mono: true,
              placeholder: "Railpack decides",
            })}
            {serviceInput("startCommand", "Start command", {
              mono: true,
              placeholder: "Railpack decides",
            })}
            {serviceInput("port", "Port", { hint: "Lift passes it to the app as PORT." })}
            {serviceInput("healthcheckPath", "Health check path", { mono: true })}
          </div>
        </section>

        {plan.databases.length > 0 ? (
          <section aria-labelledby="plan-databases" className="atmo-card flex flex-col gap-4 p-6">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <DatabaseIcon className="size-5 text-primary" aria-hidden="true" />
                <h2 id="plan-databases" className="zone-display text-2xl">
                  Database
                </h2>
              </div>
              <p className="text-muted-foreground text-sm">
                {existingPostgres
                  ? `The project already has Postgres ${existingPostgres.name}, so Lift connects the service to it instead of making another, and sets DATABASE_URL.`
                  : "Lift sets DATABASE_URL on the service once it's ready."}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {plan.databases.map((database, index) => {
                // The project's own Postgres is the one the service gets, so the card names it.
                const existing = database.type === "postgres" ? existingPostgres : undefined;
                return (
                  <label
                    key={database.name}
                    className="db-toggle"
                    data-on={databasesOn[index] || undefined}
                  >
                    <span className="db-toggle-mark" data-type={database.type} aria-hidden="true">
                      <DatabaseIcon className="size-5" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium">
                        {DB_NAMES[database.type]}{" "}
                        <span className="font-mono">{existing?.name ?? database.name}</span>
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {existing ? "Already in the project. " : ""}
                        {database.rationale}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      className="toggle"
                      checked={databasesOn[index] ?? false}
                      onChange={(event) =>
                        setDatabasesOn((current) =>
                          current.map((on, position) =>
                            position === index ? event.target.checked : on,
                          ),
                        )
                      }
                    />
                  </label>
                );
              })}
            </div>
            {errors.databases ? (
              <p className="text-destructive text-xs">{errors.databases}</p>
            ) : null}
          </section>
        ) : null}

        <section aria-labelledby="plan-variables" className="atmo-card flex flex-col gap-4 p-6">
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-center gap-2">
                <KeyRoundIcon className="size-5 text-primary" aria-hidden="true" />
                <h2 id="plan-variables" className="zone-display text-2xl">
                  Variables
                </h2>
              </div>
              <p className="text-muted-foreground text-sm">
                Values you type go straight into the service's encrypted variables.
              </p>
            </div>
            {pasteable.length > 0 ? (
              <PasteDotenv keys={pasteable.map((variable) => variable.key)} onPaste={pasteDotenv} />
            ) : null}
          </div>
          {requiredYours.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-sm">
                <span>Your values</span>
                <span className="text-muted-foreground">
                  {requiredDone} of {requiredYours.length} required filled
                </span>
              </div>
              <progress
                className="fill-progress"
                max={requiredYours.length}
                value={requiredDone}
                aria-label="Required values filled"
              />
            </div>
          ) : null}
          {plan.variables.length === 0 ? (
            <p className="text-muted-foreground text-sm">The app reads no variables.</p>
          ) : (
            <div className="flex flex-col gap-5">
              {yours.length > 0 ? (
                <div className="flex flex-col divide-y divide-border/60">
                  {yours.map((variable) => (
                    <VariableRow
                      key={variable.key}
                      variable={variable}
                      filled={filledBy(variable, databaseOn)}
                      value={values[variable.key] ?? ""}
                      error={errors[`values.${variable.key}`]}
                      onChange={(value) =>
                        setValues((current) => ({ ...current, [variable.key]: value }))
                      }
                    />
                  ))}
                </div>
              ) : null}
              {liftFills.length > 0 ? (
                <div className="lift-fills flex flex-col divide-y divide-border/60">
                  {liftFills.map((variable) => (
                    <VariableRow
                      key={variable.key}
                      variable={variable}
                      filled="lift"
                      value=""
                      error={undefined}
                      onChange={() => {}}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>

      {/* The launch bar: what will be created, the project, and the button */}
      <section aria-label="Approve the plan" className="launch-bar atmo-card">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className="text-sm">
            <span className="font-medium">Lift will create </span>
            {creates.join(", ")}.
          </p>
          {projectId ? (
            <p className="text-sm">
              Adds the service to{" "}
              <span className="font-medium">{target?.name ?? "the project you chose"}</span>.
            </p>
          ) : (
            <div className="max-w-xs">
              <FormField id="project-name" label="New project" error={errors.projectName}>
                <Input
                  id="project-name"
                  value={projectName}
                  className="plan-input"
                  onChange={(event) => setProjectName(event.target.value)}
                  {...fieldAria("project-name", errors.projectName, false)}
                />
              </FormField>
            </div>
          )}
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <Button
            size="lg"
            className="launch-button"
            disabled={!ready}
            data-launching={apply.isPending || undefined}
            onClick={approve}
          >
            <RocketGlyph className="launch-rocket h-5 w-auto" />
            Approve and deploy
          </Button>
          <p className="text-muted-foreground text-xs" aria-live="polite">
            {apply.isPending
              ? "Lift-off…"
              : missing.length > 0
                ? `Fill in ${missing.map((variable) => variable.key).join(", ")} first.`
                : !serviceReady
                  ? "Check the service's settings first."
                  : "Nothing runs until you press this."}
          </p>
          <Link
            href="/new"
            className="text-muted-foreground text-xs underline-offset-4 hover:underline"
          >
            Configure it manually instead
          </Link>
        </div>
      </section>
    </AtmoScreen>
  );
}

const DB_NAMES = { postgres: "Postgres", redis: "Redis" } as const;

const CONFIDENCE_MEANING = {
  high: "Lift found everything it needed in the repo. Check it over, then launch.",
  medium: "Some settings are Lift's best guess, so look closely before you launch.",
  low: "Lift couldn't tell much from the repo. Check every setting before you launch.",
} as const;

/** What the plan will create, as a little map: the repo, its service, and the databases. */
function CreatesDiagram({
  repo,
  branch,
  service,
  port,
  databases,
  variables,
}: {
  repo: string;
  branch: string;
  service: string;
  port: string;
  databases: { name: string; type: "postgres" | "redis"; on: boolean; existing?: boolean }[];
  variables: number;
}) {
  return (
    <section aria-label="What Lift will create" className="creates">
      <div className="creates-node">
        <GitBranchIcon className="size-5" aria-hidden="true" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-sm">{repo}</span>
          <span className="text-muted-foreground text-xs">GitHub · {branch}</span>
        </span>
      </div>
      <span className="creates-link" aria-hidden="true" />
      <div className="creates-node creates-node--main">
        <BoxIcon className="size-5" aria-hidden="true" />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-sm">{service}</span>
          <span className="text-muted-foreground text-xs">
            Service · port {port} · {plural(variables, "variable")}
          </span>
        </span>
      </div>
      {databases.map((database) => (
        <Fragment key={database.name}>
          <span className="creates-link" data-off={!database.on || undefined} aria-hidden="true" />
          <div className="creates-node" data-off={!database.on || undefined}>
            <DatabaseIcon className="size-5" aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-sm">{database.name}</span>
              <span className="text-muted-foreground text-xs">
                {DB_NAMES[database.type]}
                {database.on
                  ? database.existing
                    ? " · already in the project"
                    : ""
                  : " · not adding"}
              </span>
            </span>
          </div>
        </Fragment>
      ))}
    </section>
  );
}

/** Pastes a .env: fills the values you provide that it names, and nothing else. */
function PasteDotenv({
  keys,
  onPaste,
}: {
  /** The variables the paste may fill: the plan's values you provide. */
  keys: string[];
  onPaste: (values: Record<string, string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const parsed = parseDotenv(text);
  // Count only what it will fill: a .env's other keys are ignored.
  const count = keys.filter((key) => parsed.values[key] !== undefined).length;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setText("");
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <ClipboardPasteIcon aria-hidden="true" />
          Paste a .env
        </Button>
      </DialogTrigger>
      <DialogContent className="zone-atmosphere">
        <DialogHeader>
          <DialogTitle>Paste a .env</DialogTitle>
          <DialogDescription>
            Lift fills in the values this plan asks you for, and ignores the rest. Nothing is saved
            until you approve.
          </DialogDescription>
        </DialogHeader>
        <label htmlFor="plan-dotenv" className="sr-only">
          .env text
        </label>
        <textarea
          id="plan-dotenv"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={8}
          spellCheck={false}
          autoComplete="off"
          placeholder={"STRIPE_SECRET_KEY=sk_test_…\nSENTRY_DSN=https://…"}
          className="w-full rounded-2xl border border-input bg-transparent p-3 font-mono text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <DialogFooter>
          <span className="mr-auto text-muted-foreground text-xs">
            {count > 0
              ? `${plural(count, "value")} to fill in`
              : text.trim()
                ? "None of these are values this plan asks for"
                : "Paste KEY=value lines"}
          </span>
          <Button
            disabled={count === 0}
            onClick={() => {
              onPaste(parsed.values);
              setOpen(false);
              setText("");
            }}
          >
            Fill them in
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VariableRow({
  variable,
  filled,
  value,
  error,
  onChange,
}: {
  variable: PlanVariable;
  filled: Filled;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = `value-${variable.key}`;
  const secret = looksSecret(variable.key);
  const [shown, setShown] = useState(false);
  return (
    <div className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-start">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="break-all font-mono text-sm">
            {variable.key}
          </label>
          {filled === "lift" ? (
            <span className="ai-badge">
              <AiMark className="size-3" />
              Lift fills this
            </span>
          ) : filled === "default" ? (
            <Badge variant="outline">Default</Badge>
          ) : (
            <Badge variant="outline">You provide{variable.required ? "" : " (optional)"}</Badge>
          )}
        </div>
        {variable.description ? (
          <p className="text-muted-foreground text-xs">{variable.description}</p>
        ) : null}
      </div>
      {filled === "lift" ? (
        <p className="flex items-center gap-2 text-muted-foreground text-sm">
          {variable.source === "database" ? (
            <DatabaseIcon className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <WandSparklesIcon className="size-4 shrink-0" aria-hidden="true" />
          )}
          {variable.source === "database"
            ? "From the Postgres database"
            : "A random secret Lift makes"}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="relative">
            <Input
              id={id}
              value={value}
              autoComplete="off"
              spellCheck={false}
              type={secret && !shown ? "password" : "text"}
              className={cn("plan-input font-mono", secret && "pr-10")}
              required={variable.required}
              onChange={(event) => onChange(event.target.value)}
              {...fieldAria(id, error, false)}
            />
            {secret ? (
              <button
                type="button"
                className="reveal-button"
                aria-label={shown ? `Hide ${variable.key}` : `Show ${variable.key}`}
                aria-pressed={shown}
                onClick={() => setShown((now) => !now)}
              >
                {shown ? (
                  <EyeOffIcon aria-hidden="true" className="size-4" />
                ) : (
                  <EyeIcon aria-hidden="true" className="size-4" />
                )}
              </button>
            ) : null}
          </div>
          {error ? (
            <p id={`${id}-error`} className="text-destructive text-xs">
              {error}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
