// A selection's text as the Markdown a quote chip holds, and what the reply card reads of it. Pure: no DOM.

/** The prefix of the reply chip's id (`quote:reply:<uuid>`), telling it from a whole-answer quote chip (`quote:a:<ms>`). */
export const REPLY_CHIP_PREFIX = "quote:reply:";

/** The quote chip a selection puts in the composer's draft: `kind: "quote"` is the transcript's own quote chip. */
export type ReplyChip = {
	readonly kind: "quote";
	readonly id: string;
	readonly label: string;
	readonly text: string;
};

/** Whether `chip` is a reply chip this plugin put in the draft. */
export function isReplyChip(chip: { readonly id: string; readonly kind?: unknown }): chip is ReplyChip {
	return chip.kind === "quote" && chip.id.startsWith(REPLY_CHIP_PREFIX);
}

/** The longest run of backticks in `text`. */
function longestRun(text: string): number {
	let longest = 0;
	for (const run of text.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
	return longest;
}

/**
 * `text` (a selection's text) as quote Markdown: trimmed, its lines as they were. A selection wholly inside a code
 * block (`code`) is wrapped in a fence longer than any run of backticks in it, so the code stays code. The composer
 * turns the chip's text into a blockquote at send: every line `> `, a blank line `>`.
 */
export function quoteMarkdown(text: string, code: boolean): string {
	const normalized = text.replace(/\r\n?/g, "\n").trim();
	if (normalized === "") return "";
	if (!code) return normalized;
	const ticks = "`".repeat(Math.max(3, longestRun(normalized) + 1));
	return `${ticks}\n${normalized}\n${ticks}`;
}

/** `text` on one line: each run of whitespace one space. */
export function collapse(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/** A quote chip's label and the card's snippet: its text on one line, cut after `max` code points with an ellipsis. */
export function labelOf(text: string, max = 200): string {
	const plain = collapse(text);
	let end = 0;
	let count = 0;
	for (const point of plain) {
		if (count === max) return `${plain.slice(0, end)}…`;
		end += point.length;
		count += 1;
	}
	return plain;
}
