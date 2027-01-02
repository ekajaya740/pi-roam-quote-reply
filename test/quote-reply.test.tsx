// The quote reply part in a real page on a real Pi (`componentPage`): selecting text in an answer floats the pill,
// pressing it draws the reply card at the top of the composer and puts the quote chip in the draft, the card's body
// flashes the quoted message, its × drops the quote and keeps the reply, and a send carries the quote as a blockquote.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Composer } from "@earendil-works/pi-roam/v1/web/transcript";

/** Selects the characters `[from, to)` of the text node under `element`, and tells the page. */
function select(element: Element, from: number, to: number): void {
	const node = element.firstChild;
	assert.ok(node !== null && node.nodeType === Node.TEXT_NODE, "a text node");
	const range = document.createRange();
	range.setStart(node, from);
	range.setEnd(node, to);
	const selection = window.getSelection();
	assert.ok(selection !== null);
	selection.removeAllRanges();
	selection.addRange(range);
	document.dispatchEvent(new Event("selectionchange"));
}

/** Waits (a few seconds at most) until `probe` gives a value, and gives it. */
async function until<T>(probe: () => T | null | undefined | false, why: string): Promise<T> {
	const start = Date.now();
	for (;;) {
		const value = probe();
		if (value !== null && value !== undefined && value !== false) return value;
		if (Date.now() - start > 5000) throw new Error(`timed out waiting for ${why}`);
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

/** The field's words: without its chips (hidden, their own text) and the zero-width spaces around them. */
function said(): string {
	const prompt = document.querySelector("[data-message]");
	if (prompt === null) return "";
	const copy = prompt.cloneNode(true) as HTMLElement;
	for (const host of copy.querySelectorAll("[data-chip-id]")) host.remove();
	return (copy.textContent ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`);

it("quotes a selection into the composer, goes to the message, and drops the quote", async () => {
	const page = await componentPage({ as: "participant" });
	const sent: unknown[] = [];
	page.render(
		<div>
			<article data-transcript-answer="final">
				<p id="answer-text">The parser walks the text line by line.</p>
			</article>
			<Composer
				draft="quote-reply-test"
				where={{ workspace: page.pi }}
				send={async (parts) => {
					sent.push(parts);
				}}
			/>
		</div>,
	);
	await page.loaded();

	const answer = document.getElementById("answer-text");
	assert.ok(answer !== null);
	select(answer, 0, 16);

	// The pill floats over the selection; pressing it quotes into the draft.
	const pill = await until(() => document.querySelector<HTMLElement>("[data-quote-reply-pill]"), "the pill");
	await page.user.click(pill);

	// The card draws at the top of the field's frame, the chip is in the draft, the field holds no words yet.
	const card = await until(
		() => document.querySelector<HTMLElement>("[data-quote-reply-card] .body, [data-quote-reply-card] button"),
		"the card",
	);
	const box = card.closest("[data-quote-reply-card]") ?? card;
	assert.match(box.textContent ?? "", /Replying to Pi/);
	assert.match(box.textContent ?? "", /The parser walks/);
	const field = document.querySelector("[data-composer-field]");
	assert.ok(field?.contains(box) === true, "the card is in the field's frame");
	assert.ok(document.querySelector("[data-chip-id^='quote:reply:']") !== null, "the reply chip is in the draft");
	assert.equal(said(), "", "the field holds no words yet");

	// Type the reply under the quote.
	await page.user.type(document.querySelector("[data-message]") as HTMLElement, "Why does that matter?");
	await until(() => said() === "Why does that matter?", "the reply typed");

	// Pressing the card goes to the quoted message (it flashes).
	const body = await until(() => byLabel("Go to quoted message"), "the card's body");
	await page.user.click(body);
	await until(() => document.querySelector("[data-quote-reply-flash]") !== null, "the answer flashes");

	// A send carries the quote as a Markdown blockquote in its own paragraph, before the reply.
	await page.user.keyboard("{Enter}");
	await until(() => sent.length === 1, "the send");
	assert.deepEqual(sent[0], ["> The parser walks\n\nWhy does that matter?"]);
	await until(() => document.querySelector("[data-chip-id^='quote:reply:']") === null, "the chip gone");

	// Quote again, then the card's × drops the quote and keeps the words.
	select(answer, 0, 16);
	const again = await until(() => document.querySelector<HTMLElement>("[data-quote-reply-pill]"), "the pill again");
	await page.user.click(again);
	await until(() => byLabel("Remove quote"), "the card again");
	await page.user.type(document.querySelector("[data-message]") as HTMLElement, "Typed");
	await until(() => said() === "Typed", "the words typed");
	await page.user.click(await until(() => byLabel("Remove quote"), "the remove button"));
	await until(() => document.querySelector("[data-quote-reply-card]") === null, "the card gone");
	await until(() => document.querySelector("[data-chip-id^='quote:reply:']") === null, "the chip gone");
	await until(() => said() === "Typed", "the words kept");
});

it("quotes a selection in a chat bubble and names its sender in the card", async () => {
	const page = await componentPage({ as: "participant" });
	const sent: unknown[] = [];
	page.render(
		<div>
			<article data-transcript-user="person">
				<div data-transcript-sender="person">Anna</div>
				<p id="bubble-text">Hand me the notes before lunch.</p>
			</article>
			<Composer
				draft="quote-reply-test-bubble"
				where={{ workspace: page.pi }}
				send={async (parts) => {
					sent.push(parts);
				}}
			/>
		</div>,
	);
	await page.loaded();
	const bubble = document.getElementById("bubble-text");
	assert.ok(bubble !== null);
	select(bubble, 0, 7);

	const pill = await until(() => document.querySelector<HTMLElement>("[data-quote-reply-pill]"), "the pill");
	await page.user.click(pill);
	const box = await until(() => document.querySelector<HTMLElement>("[data-quote-reply-card]"), "the card");
	assert.match(box.textContent ?? "", /Replying to Anna/);
	assert.match(box.textContent ?? "", /Hand me/);

	await page.user.type(document.querySelector("[data-message]") as HTMLElement, "Soon.");
	await until(() => said() === "Soon.", "the reply typed");
	await page.user.keyboard("{Enter}");
	await until(() => sent.length === 1, "the send");
	assert.deepEqual(sent[0], ["> Hand me\n\nSoon."]);
});

it("shows a reply arrow under the reader's own message and quotes the whole bubble", async () => {
	const page = await componentPage({ as: "participant" });
	const sent: unknown[] = [];
	page.render(
		<div>
			<article aria-label="You" data-align="end" data-time="" data-transcript-user="own">
				<div>
					<div>
						<p>Ship the quote reply icon under my bubbles.</p>
						<p>And keep it quiet.</p>
					</div>
					<div>
						<span aria-hidden="true" />
						<time>14:14</time>
					</div>
				</div>
			</article>
			<Composer
				draft="quote-reply-test-own"
				where={{ workspace: page.pi }}
				send={async (parts) => {
					sent.push(parts);
				}}
			/>
		</div>,
	);
	await page.loaded();

	// The reply arrow draws in its own host inside the message, under the bubble, and names Quote.
	const action = await until(
		() => document.querySelector<HTMLElement>("[data-quote-reply-action]"),
		"the reply arrow",
	);
	assert.equal(action.getAttribute("aria-label"), "Quote");
	const host = action.closest("[data-quote-reply-actions]");
	assert.ok(host !== null && host.parentElement?.getAttribute("data-transcript-user") === "own");

	// Pressing it quotes the whole bubble (its paragraphs as lines) into the card, naming the reader.
	await page.user.click(action);
	const box = await until(() => document.querySelector("[data-quote-reply-card]"), "the card");
	assert.match(box.textContent ?? "", /Replying to You/);
	assert.match(box.textContent ?? "", /Ship the quote reply icon/);
	await page.user.type(document.querySelector("[data-message]") as HTMLElement, "Will do.");
	await until(() => said() === "Will do.", "the reply typed");
	await page.user.keyboard("{Enter}");
	await until(() => sent.length === 1, "the send");
	assert.deepEqual(sent[0], ["> Ship the quote reply icon under my bubbles.\n> And keep it quiet.\n\nWill do."]);
});

it("goes to the quoted message when a sent bubble's quote reference is pressed or pressed from the keyboard", async () => {
	const page = await componentPage({ as: "participant" });
	page.render(
		<div>
			<article data-transcript-answer="final" id="source-answer">
				<p>Left: Phase 6 — the surfacesJob page detail.</p>
			</article>
			<article aria-label="You" data-transcript-user="own">
				<blockquote data-transcript-quoted="">
					<div>Left: Phase 6 — the surfacesJob page detail.</div>
				</blockquote>
				<p>this seems still be a phase.</p>
			</article>
			<Composer draft="quote-reply-test-jump" where={{ workspace: page.pi }} send={async () => {}} />
		</div>,
	);
	await page.loaded();

	// The quote reference is marked as a control (a button, focusable) as the plugin sees it draw.
	const quote = await until(() => document.querySelector<HTMLElement>("[data-transcript-quoted]"), "the quote");
	await until(() => quote.getAttribute("role") === "button" && quote.tabIndex === 0, "the quote marked");

	// A press goes to the message it quotes (the answer flashes, not the reply).
	await page.user.click(quote);
	const flashed = await until(() => document.querySelector("[data-quote-reply-flash]"), "the source flashed");
	assert.ok(flashed.id === "source-answer", "the quoted message flashes, not the reply holding the quote");

	// Enter on the focused quote goes to it again.
	flashed.removeAttribute("data-quote-reply-flash");
	quote.focus();
	await page.user.keyboard("{Enter}");
	await until(() => document.querySelector("[data-quote-reply-flash]") === flashed, "the source flashed again");
});

it("shows no pill for a selection outside an answer", async () => {
	const page = await componentPage({ as: "participant" });
	page.render(
		<div>
			<p id="loose">Loose words, no answer here.</p>
			<Composer draft="quote-reply-test-2" where={{ workspace: page.pi }} send={async () => {}} />
		</div>,
	);
	await page.loaded();
	const loose = document.getElementById("loose");
	assert.ok(loose !== null);
	select(loose, 0, 5);
	await new Promise((resolve) => setTimeout(resolve, 300));
	assert.ok(document.querySelector("[data-quote-reply-pill]") === null, "no pill outside an answer");
});

it("floats the pill above a selection of several lines, clear of the highlighted words", async () => {
	const page = await componentPage({ as: "participant" });
	page.render(
		<div>
			{/* Room above the answer, so the pill has the space it takes above the selection. */}
			<div style={{ blockSize: "220px" }} />
			<article data-transcript-answer="final">
				<p id="long-answer">
					The parser walks the text line by line,
					<br />
					and keeps what it finds in the catalog,
					<br />
					so a restart reads the same words again.
				</p>
			</article>
			<Composer draft="quote-reply-test-lines" where={{ workspace: page.pi }} send={async () => {}} />
		</div>,
	);
	await page.loaded();
	const text = document.getElementById("long-answer");
	assert.ok(text !== null, "the answer");
	const range = document.createRange();
	range.selectNodeContents(text);
	const selection = window.getSelection();
	assert.ok(selection !== null);
	selection.removeAllRanges();
	selection.addRange(range);
	document.dispatchEvent(new Event("selectionchange"));

	const pill = await until(() => document.querySelector<HTMLElement>("[data-quote-reply-pill]"), "the pill");
	const lines = Array.from(range.getClientRects()).filter((line) => line.height > 0);
	assert.ok(lines.length >= 3, "the selection holds several lines");
	const first = lines[0] as DOMRect;
	const pillBox = pill.getBoundingClientRect();
	// The pill hangs above the selection's first line, not inside the selection (it used to follow the last line).
	assert.ok(pillBox.bottom <= first.top, "the pill is above the selection");
	assert.ok(pillBox.top >= 0, "the pill is in view");
	assert.ok(pill.hasAttribute("data-below") === false, "the pill hangs above");
});
