# Architecture and decisions

Lift is designed as a monorepo containing seven applications and three shared packages. Its architecture has two main environments: the control plane and the worker. The control plane hosts the web dashboard, REST API, collaboration server and AI services, alongside PostgreSQL for platform data and Redis for jobs, logs and events. The worker handles application builds and deployments, runs deployed containers, manages routing, and supports application logs, metrics and databases.

The two environments communicate through Redis job queues and internal API requests. When a deployment is requested, the control plane sends work to the worker, which builds the application using Railpack or a supplied Dockerfile, starts its container and reports its status. Traefik handles routing and HTTPS for the dashboard and deployed applications. PostgreSQL stores platform information, while Redis supports background jobs and real-time communication.

The system uses TypeScript and Node.js across its applications. The web application is built with Next.js and React, the API uses Fastify, and Drizzle ORM connects the services to PostgreSQL. Redis and BullMQ handle background jobs, while Docker and BuildKit support application builds and execution. Yjs and Hocuspocus provide the collaborative editing functionality.

The team selected pnpm workspaces and Turborepo to manage the monorepo and coordinate development across multiple applications. Biome provides linting and formatting, Vitest supports unit and evaluation testing, while Playwright is planned for end-to-end testing. These decisions helped keep development tools and shared dependencies consistent across the team. Further architectural decisions are documented in [docs/adr/](../adr/).
