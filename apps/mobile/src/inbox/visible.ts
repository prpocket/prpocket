// Text can hold characters that show nothing, or that make a line read in another order than it runs.

/** A joiner between two letters or emoji belongs there (Hindi, Persian, family emoji). Next to plain ASCII, or alone, it only hides something. */
const JOINER = "(?:(?<![^\\u0000-\\u007f])[\\u200c\\u200d]|[\\u200c\\u200d](?![^\\u0000-\\u007f]))";
/** Control characters except tab and line breaks, soft hyphen, text direction, zero width, blank letters, and copies of ASCII that no font shows. */
const NOTHING_TO_SEE =
  "[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f-\\u009f\\u00ad\\u061c\\u115f\\u1160\\u180e\\u200b\\u200e\\u200f\\u2028-\\u202e\\u2060-\\u206f\\u3164\\ufeff\\uffa0\\u{e0000}-\\u{e01ef}]";
/** A lone carriage return hides nothing at the end of a line, where Windows puts it. */
const HIDDEN = new RegExp(`${NOTHING_TO_SEE}|\\r(?!\\n|$)|${JOINER}`, "gu");

const named = (hidden: string): string => `⟨U+${(hidden.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`;

/** For what the user approves, such as code and file names: hidden characters are shown by their number. */
export const showHidden = (text: string): string => text.replace(HIDDEN, named);

/** For what the user reads or passes on, such as comments: hidden characters are left out, so nothing is sent that wasn't seen. */
export const dropHidden = (text: string): string => text.replace(HIDDEN, "");
