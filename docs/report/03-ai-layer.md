# AI layer and evaluation results

Lift includes an AI planner that analyses a GitHub repository and generates a deployment plan. The evaluation framework was created to assess how accurately the planner identifies the services, service types, ports, start commands, databases and required environment variables in a repository.

The evaluation runner uses pinned repository commits and compares the generated plans against expected plans. It records results for individual cases and counts API errors as unsuccessful cases. Unit tests also cover command comparison, plan scoring, response validation and error handling.

The current evaluation runner focuses on healthy repository cases. It does not yet measure deployment success, autofix performance or resistance to prompt injection. These are important limitations when interpreting its results.

**Evaluation results:** Lyse to provide the final evaluation figures, including the number of successful cases, overall plan accuracy and any relevant breakdowns. Do not insert unverified figures.

See the [evaluation documentation](../../evals/README.md) for the methodology and instructions.
