import { EditSuggestion, EditSuggestionBody, ServiceId } from "@lift/shared";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { requireUser } from "../../plugins/auth";
import type { AgentClient } from "../../services/agent-client";
import { accessService } from "../../services/services";

const ServiceParams = z.object({ serviceId: ServiceId });

/**
 * The live editor's "Edit with AI": the assistant rewrites the selected code. Only a suggestion:
 * nothing changes until the person accepts it in the editor, which writes it into the shared
 * document like their own typing. Editors and owners only, as the code is theirs to change.
 */
export const editorSuggestionRoutes: FastifyPluginAsyncZod<{ agent: AgentClient }> = async (
  app,
  { agent },
) => {
  app.post(
    "/services/:serviceId/editor/suggestions",
    {
      // It spends the AI budget on code it would change, so a personal token needs deploy.
      config: { scope: "deploy" },
      schema: {
        summary: "Ask the assistant to rewrite selected code; nothing changes until you accept",
        description:
          "The assistant reads `selection` and up to 8,000 characters on each side (`before`, `after`), and answers with a `replacement` and a one-sentence `summary`, usually within 20 seconds. A selection holding something that looks like a secret is refused (400). It counts against your daily AI budget (429 when spent).",
        tags: ["editor"],
        params: ServiceParams,
        body: EditSuggestionBody,
        response: { 200: EditSuggestion },
      },
    },
    async (request) => {
      const user = requireUser(request);
      await accessService(app.db, request.params.serviceId, user.id, "editor");
      return agent.edit(user.id, request.body);
    },
  );
};
