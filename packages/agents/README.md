# @prpocket/agents

How PRPocket starts an AI agent on a pull request and follows its work. No dependencies, and no network calls of its own: it is handed a GitHub client.

| File | What it does |
|---|---|
| `src/index.ts` | The `AgentAdapter` interface, and the adapter that runs Claude in your fork |
| `src/workflow.ts` | Recognises a project's tools and writes the workflow file for its fork |
| `src/setup.ts` | Checks what a fork still needs |
| `src/stages.ts` | Turns a workflow's steps into progress a person can read |
| `templates/prpocket-fix.yml` | The workflow for a plain npm project, to read or copy |

The template must equal what `src/workflow.ts` writes; a test compares them. When forks should be offered a new workflow, raise `WORKFLOW_VERSION`.

```bash
npm test
```

**Adding another agent:** implement `AgentAdapter`. `status` may report `staged` only when a new commit really exists, and `confirm` must refuse if anything moved since the user read it.
