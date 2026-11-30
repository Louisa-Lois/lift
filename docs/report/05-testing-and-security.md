# Testing and security

Lift's testing strategy is designed to check the system at different levels. Unit tests use Vitest to check individual components and functions, including state management, cryptography, validation and CLI argument handling. API integration tests use real PostgreSQL and Redis services to test routes, permissions, webhooks and event streams. Worker integration tests use Docker to check application builds, container execution, resource limits and cleanup.

The project also uses shared Zod schemas for contract testing. These schemas help ensure that API responses and frontend mocks follow the same agreed structures. Playwright is intended for end-to-end testing of the main demo flow, covering activities such as signing in, deploying an application, managing variables, using databases and rolling back deployments.

Security is addressed through a checklist covering areas such as environment variables, access controls, infrastructure exposure, container restrictions and protection against abuse. The checklist is intended to be verified with the relevant workstream owners, with evidence recorded against each item. The testing and security requirements are documented in [the quality and delivery PRD](../prd/05-quality-delivery.md).

**Verification status:** The Playwright end-to-end test is not yet implemented; the current `pnpm demo:check` command exits with a message referring to QA-06 and QA-09. Other testing and security requirements must only be reported as completed where implementation results and supporting evidence have been confirmed.
