// The plugin's texts people read: the pill over a selection and the reply card at the top of the composer.

import { quoteResponsePlugin } from "./plugin.ts";

export const messages = quoteResponsePlugin.messages({
	en: {
		/** The pill that floats over a selection in an answer. */
		quote: "Quote",
		/** The card's line naming what the reply answers. */
		replyingTo: "Replying to Pi",
		/** The card body's name: a press scrolls the quoted message into view. */
		goToMessage: "Go to quoted message",
		/** The card's ×. */
		removeQuote: "Remove quote",
	},
});
