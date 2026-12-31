// The plugin's texts people read: the pill over a selection, the reply card at the top of the composer and the quote
// reference in a sent message bubble.

import { quoteResponsePlugin } from "./plugin.ts";

export const messages = quoteResponsePlugin.messages({
	en: {
		/** The pill that floats over a selection in a message (an answer or a bubble). */
		quote: "Quote",
		/** The card's line naming what the reply answers: the agent's answer. */
		replyingTo: "Replying to Pi",
		/** The card's line for a message bubble whose sender it names. */
		replyingToName: (name: string) => `Replying to ${name}`,
		/** The card's line for a message bubble that names no sender. */
		replyingToMessage: "Replying to message",
		/** The card body's and a quote reference's name: a press goes to the quoted message. */
		goToMessage: "Go to quoted message",
		/** The card's ×. */
		removeQuote: "Remove quote",
	},
});
