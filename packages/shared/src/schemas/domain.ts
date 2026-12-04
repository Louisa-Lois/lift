import { z } from "zod";
import { DomainKind, DomainStatus } from "../enums";
import { DomainId, ServiceId } from "../ids";
import { Hostname, Timestamp } from "./common";

/** A service may have this many custom domains, besides the one Lift generates. */
export const MAX_CUSTOM_DOMAINS = 5;

/**
 * `GET /services/:id/domains` (BE-22). The generated domain is created with its service, `active`.
 * A custom one starts `pending`; once its DNS points at the service's generated hostname,
 * `POST /domains/:id/verify` makes it `active`, and the service's running image starts again
 * answering on it too, with its own Let's Encrypt certificate.
 */
export const Domain = z.object({
  id: DomainId,
  serviceId: ServiceId,
  hostname: Hostname,
  kind: DomainKind,
  status: DomainStatus,
  verifiedAt: Timestamp.nullable(),
  createdAt: Timestamp,
});
export type Domain = z.infer<typeof Domain>;

/** `POST /services/:id/domains`: a custom domain, `pending` until verified. */
export const CreateDomainBody = z.strictObject({ hostname: Hostname });
export type CreateDomainBody = z.infer<typeof CreateDomainBody>;
