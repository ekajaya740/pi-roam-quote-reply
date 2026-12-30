// The quote response plugin on the page: one composer part, in the `below` slot (a phone never moves it into More), that
// draws the "Quote" pill over a selection and the "Replying to Pi" card at the top of the composer's field.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { quoteResponsePlugin } from "./plugin.ts";
import { QuoteResponse } from "./quote-response.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "below", part: quoteResponsePlugin.id("quote"), component: QuoteResponse });
});
