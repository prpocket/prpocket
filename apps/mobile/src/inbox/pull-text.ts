// The title and description of a pull request the user is about to open on GitHub.
import type { PullDraft, RunView } from "./types.ts";

export interface PullText {
  title: string;
  body: string;
}

const TASK = "Write the title and description of the pull request for this branch";
const MAX_TEMPLATE = 5_000;

/** What Claude is asked. The draft has the project's template, or what is known so far. */
export const writeInstruction = ({ title, body, template }: Pick<PullDraft, "title" | "body" | "template">): string => `${TASK}

Read what the branch changes. Answer with nothing but the text itself, ready to paste:
The first line is "Title: " and a title like those of the project's recent commits${/^[A-Z][A-Z\d_]*-\d+: /.test(title) ? `, starting with "${title.split(" ")[0]}"` : ""}. After an empty line comes the description, as Markdown.
${template ? "Fill in the project's template below and keep its headings and checkboxes. Leave out its notes to the author." : "Say in a few plain sentences what changes and why, then how it can be tested."}
Keep the line that names the issue. Tick a checkbox only when you saw in the code that it is true, and leave the others for the user. Don't claim that you ran something. If the template asks about the use of AI, say that you helped, by your name.

The issue is called "${title}". ${template ? "The template" : "What is known so far"}:
${body.slice(0, MAX_TEMPLATE)}`;

/** Claude's text, when this answer is one. */
export function writtenText({ instruction, answer }: Pick<RunView, "instruction" | "answer">): PullText | null {
  if (!instruction.startsWith(TASK) || !answer) return null;
  // Some answers come wrapped in a code block.
  const text = answer.trim().replace(/^```(?:markdown|md)?\n([\s\S]*)\n```$/, "$1").trim();
  const [, title, body] = /^[*_#\s]*Title:[*_]*[ \t]*(.+?)[*_]*(?:\n([\s\S]*))?$/i.exec(text) ?? [];
  return title ? { title: title.replace(/^`|`$/g, "").trim(), body: (body ?? "").trim() } : { title: "", body: text };
}

/** GitHub refuses longer addresses. */
const MAX_URL = 7_500;

/** GitHub's page with the text filled in. `fits` is false when the description is too long to send along. */
export function openAddress(url: string, { title, body }: PullText): { url: string; fits: boolean } {
  const address = (more: Record<string, string>) => `${url}?${new URLSearchParams({ expand: "1", title: title.trim(), ...more })}`;
  const full = address({ body });
  return full.length <= MAX_URL ? { url: full, fits: true } : { url: address({}), fits: false };
}
