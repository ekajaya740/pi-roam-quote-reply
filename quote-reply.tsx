// The quote reply part of a composer. Selecting text inside any message (an answer or a chat bubble) floats a
// "Quote" pill beside the selection; pressing it puts a reply chip in the draft and draws the "Replying to …" card at
// the top of the composer's field, keeping the quoted passage softly highlighted in the message. Under every message
// the reader sent there is also a reply arrow: pressing it quotes the whole bubble, as selecting all its words does.
// Pressing the card goes to the quoted message; its × drops the quote and keeps the reply. Sending is the composer's
// own: the chip becomes a Markdown blockquote in its own paragraph, and the bubble shows it as a quote reference.
// Pressing that quote in the sent bubble goes to the message it quotes, as the card does.
//
// The chip is the reply's data: the transcript's own quote chip (`kind: "quote"`), so undo, Backspace-removal, the
// draft kept across page loads and the send all work as for a quoted whole answer. The plugin's CSS hides it in the
// field and draws the card in its place.

import { Composer, type ComposerValue } from "@earendil-works/elanor-react";
import { CloseIcon, createPortal, ReplyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { collapse, isReplyChip, labelOf, quoteMarkdown, REPLY_CHIP_PREFIX, type ReplyChip } from "./quote-markdown.ts";
import "./quote-reply.css";
import styles from "./quote-reply.module.css";

/** Where the pill sits: viewport coordinates of the point it is anchored to, and whether it hangs below the selection. */
type Placement = { readonly x: number; readonly y: number; readonly below: boolean };

/**
 * The message each live reply chip quotes: the selection's range in it, its element, and the name the reply card calls it
 * (`undefined` for the agent's answer, "Pi"; `null` for a bubble naming no one).
 */
const sources = new Map<
	string,
	{ readonly range: Range; readonly element: Element | null; readonly name: string | null | undefined }
>();

/** The CSS Custom Highlight's name: the quoted passage marked while its reply is open. */
const HIGHLIGHT = "quote-reply-source";

/** The attribute that flashes the quoted message after a press on the card or on a quote reference. */
const FLASH = "data-quote-reply-flash";

/** A quote reference in a sent message bubble (the transcript's `Message.Quote`), and the attribute the plugin adds to it. */
const QUOTED = "[data-transcript-quoted]";
const QUOTE_LINK = "data-quote-reply-link";

/** The messages a reply may quote and go back to: the agent's answers and every message bubble. */
const MESSAGES = "[data-transcript-answer], [data-transcript-user]";

/** A committed message the reader sent: every own bubble with a time (queued and handed sends have none). */
const OWN = '[data-transcript-user="own"][data-time]';

/** The block elements of a message's words: a quote takes a new line between two of them. */
const BLOCKS = "p, li, pre, h1, h2, h3, h4, h5, h6";

/** The reply arrow the plugin keeps under each own message: its host in the message and its portal's key. */
type ReplyAction = { readonly id: number; readonly message: Element; readonly host: HTMLElement };

/** How much of a quoted passage's start finds its message: enough to tell it apart, short enough to match a cut. */
const NEEDLE = 48;

/** The gap the pill keeps from the line of text it hangs off. */
const PILL_GAP = 10;

/**
 * The room the pill needs above or below a line: its own height (about 28px) and its gap. The pill goes outside the
 * selection, which holds its whole height, so a selection of one line is cleared on either side.
 */
const PILL_ROOM = 38;

/** The reply chip in `value`, if any (the first: this plugin keeps one per draft). */
function selectReplyChip(value: ComposerValue<ReplyChip>): ReplyChip | undefined {
	for (const segment of value) if (typeof segment !== "string" && isReplyChip(segment)) return segment;
	return undefined;
}

/** Where the reply chip sits in `value`, as a value offset (a chip counts as one character); -1 when there is none. */
function replyChipOffset(value: ComposerValue<ReplyChip>): number {
	let offset = 0;
	for (const segment of value) {
		if (typeof segment === "string") offset += segment.length;
		else if (isReplyChip(segment)) return offset;
		else offset += 1;
	}
	return -1;
}

/** The element `node` is or is in. */
function elementOf(node: Node): Element | null {
	return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

/** The pane a node sits in: a subagent's pane, else the session's frame (or the session's own view). */
function paneOf(element: Element | null): Element | null {
	if (element === null) return null;
	return (
		element.closest("[data-subagents-pane]") ??
		element.closest("[data-coding-session]") ??
		element.closest("[data-transcript-session]")
	);
}

/** The message `range` selects within, when the whole selection lies inside one message (an answer or a bubble). */
function messageOf(range: Range): Element | null {
	const start = elementOf(range.startContainer);
	const end = elementOf(range.endContainer);
	const message = start?.closest(MESSAGES) ?? null;
	return message !== null && end !== null && message.contains(end) ? message : null;
}

/** Whether `range` lies wholly inside one code block (`pre`): its text is fenced when quoted. */
function inCodeBlock(range: Range): boolean {
	const pre = elementOf(range.commonAncestorContainer)?.closest("pre") ?? null;
	return pre?.contains(range.startContainer) === true && pre.contains(range.endContainer);
}

/** Marks every live source range in the answers (`CSS.highlights`, where the browser has it). */
function syncHighlight(): void {
	if (typeof CSS === "undefined" || CSS.highlights === undefined || typeof Highlight === "undefined") return;
	const ranges: Range[] = [];
	for (const source of sources.values()) {
		if (source.range.startContainer.isConnected) ranges.push(source.range);
	}
	if (ranges.length === 0) CSS.highlights.delete(HIGHLIGHT);
	else CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges));
}

/** Flashes the quoted message: a soft accent wash that fades out (the CSS animation on the attribute). */
function flash(element: Element): void {
	element.setAttribute(FLASH, "");
	window.setTimeout(() => element.removeAttribute(FLASH), 1100);
}

/** `message`'s own words: its text without the quote references it holds (a reply quotes its source's words). */
function ownText(message: Element): string {
	const words: string[] = [];
	const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		const quoted = elementOf(node)?.closest(QUOTED) ?? null;
		if (quoted !== null && message.contains(quoted)) continue;
		words.push(node.textContent ?? "");
	}
	return collapse(words.join(" "));
}

/**
 * The message in `pane` whose own words hold `text` (all of it, else its first `NEEDLE` characters): the messages
 * before `from` nearest first (a reply's source is what came before it), then any others newest first; `from` itself
 * is never it (the reply holds the same words in its quote). `null` when none holds them.
 */
function findMessageByText(text: string, pane: Element | null, from?: Element | null): Element | null {
	const whole = collapse(text);
	if (whole === "") return null;
	const scope: ParentNode = pane ?? document;
	const others = Array.from(scope.querySelectorAll(MESSAGES)).filter((message) => message !== from);
	let order: Element[];
	if (from === undefined || from === null) order = others.reverse();
	else {
		const before = others.filter(
			(message) => (from.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
		);
		const after = others.filter(
			(message) => (from.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
		);
		order = [...before.reverse(), ...after];
	}
	const words = order.map((message) => [message, ownText(message)] as const);
	const start = whole.slice(0, NEEDLE);
	for (const [message, said] of words) if (said.includes(whole)) return message;
	if (start !== whole) for (const [message, said] of words) if (said.includes(start)) return message;
	return null;
}

/** The name the reply card gives what it answers: `undefined` for the agent's answer ("Pi"), `null` for a bubble that
 * names no one, else its sender's name (the reader's own bubble's label, "You").
 */
function sourceName(message: Element): string | null | undefined {
	if (message.matches("[data-transcript-answer]")) return undefined;
	const sender = collapse(message.querySelector("[data-transcript-sender]")?.textContent ?? "");
	if (sender !== "") return sender;
	const label = collapse(message.getAttribute("aria-label") ?? "");
	return label === "" ? null : label;
}

/**
 * The reader's own message `message` as a whole-bubble quote: its words (its paragraphs' lines, without the quote
 * references it holds, its time or the plugin's own button) as Markdown, and the range over them to highlight.
 * `null` when it has no words to quote (only pictures, or an empty body).
 */
function messageQuote(message: Element): { readonly markdown: string; readonly range: Range } | null {
	const bubble = message.firstElementChild;
	if (bubble === null) return null;
	const nodes: Text[] = [];
	const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		const text = node as Text;
		if ((text.textContent ?? "").trim() === "") continue;
		const parent = elementOf(text);
		if (parent === null) continue;
		if (
			parent.closest(QUOTED) !== null ||
			parent.closest("[data-quote-reply-actions]") !== null ||
			parent.closest("time") !== null ||
			parent.closest('[aria-hidden="true"]') !== null
		) {
			continue;
		}
		nodes.push(text);
	}
	const first = nodes[0];
	const last = nodes[nodes.length - 1];
	if (first === undefined || last === undefined) return null;
	let raw = "";
	let block: Element | null = null;
	for (const node of nodes) {
		const next = elementOf(node)?.closest(BLOCKS) ?? bubble;
		if (block !== null && next !== block) raw += "\n";
		raw += node.textContent ?? "";
		block = next;
	}
	const markdown = quoteMarkdown(raw, false);
	if (markdown === "") return null;
	const range = document.createRange();
	range.setStart(first, 0);
	range.setEnd(last, last.length);
	return { markdown, range };
}

/** Scrolls the quoted message to the top of the view and flashes it. */
function goTo(message: Element): void {
	const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	message.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
	flash(message);
}

/** Goes to the message `chip` quotes: the one remembered while its reply is open, else found by its words. */
function goToSource(chip: ReplyChip, pane: Element | null): void {
	const remembered = sources.get(chip.id)?.element ?? null;
	const target = remembered?.isConnected === true ? remembered : findMessageByText(chip.text, pane);
	if (target !== null) goTo(target);
}

/** A press on a control of the card or the pill leaves the focus (and the caret) in the field, and keeps the selection. */
function keepFocus(event: { preventDefault(): void }): void {
	event.preventDefault();
}

/**
 * The composer's quote reply part. Drawn inside the composer's root (Elanor's `Composer.Root`), so it reads and
 * writes the draft through Elanor's own composer actions: the chip is inserted at the draft's start, replaced when a
 * second passage is quoted, and removed by the card's ×.
 */
export function QuoteReply() {
	const { t } = useMessages(messages);
	const actions = Composer.useActions<ReplyChip>();
	const chip = Composer.useValue<ReplyChip, ReplyChip | undefined>(selectReplyChip);
	const chipOffset = Composer.useValue<ReplyChip, number>(replyChipOffset);
	const anchor = useRef<HTMLSpanElement>(null);
	const field = useRef<HTMLElement | null>(null);
	const panel = useRef<HTMLElement | null>(null);
	const [cardHost, setCardHost] = useState<HTMLElement | null>(null);
	const [pill, setPill] = useState<Placement | null>(null);
	const [sourceCalled, setSourceCalled] = useState<string | null | undefined>(undefined);
	const selected = useRef<Range | null>(null);
	const placed = useRef<Placement | null>(null);
	const lastChip = useRef<string | undefined>(undefined);
	const [targets, setTargets] = useState<readonly ReplyAction[]>([]);
	const targetIds = useRef(new WeakMap<Element, number>());
	const nextTargetId = useRef(1);

	// The card's place: the top of the field's own frame (Elanor's input group, a column: the card, the prompt, the
	// controls), before the prompt. The container is this plugin's, removed with the part.
	useEffect(() => {
		// The anchor is in the row under the frame (`below`), beside the panel (not inside it): the panel is found
		// from the row's parent, and the field (Elanor's input group) from the panel.
		const row = anchor.current?.closest("[data-composer-below]") ?? null;
		const panelElement = row?.parentElement?.querySelector<HTMLElement>("[data-composer]") ?? null;
		const frame = panelElement?.querySelector<HTMLElement>("[data-composer-field]") ?? null;
		if (frame === null || panelElement === null) return;
		field.current = frame;
		panel.current = panelElement;
		const host = document.createElement("div");
		host.setAttribute("data-quote-reply-host", "");
		frame.insertBefore(host, frame.firstChild);
		setCardHost(host);
		return () => {
			field.current = null;
			panel.current = null;
			host.remove();
			setCardHost(null);
		};
	}, []);

	// The name the card gives its source ("Replying to Pi", "Replying to Anna"): the message remembered when it was
	// quoted, else (a draft kept from a page load) the message found by its words.
	useEffect(() => {
		if (chip === undefined) {
			setSourceCalled(undefined);
			return;
		}
		const known = sources.get(chip.id);
		if (known !== undefined) {
			setSourceCalled(known.name);
			return;
		}
		const message = findMessageByText(chip.text, paneOf(anchor.current));
		setSourceCalled(message === null ? undefined : sourceName(message));
	}, [chip]);

	// A quote reference in a sent bubble goes to the message it quotes: a press, or Enter or Space on it, scrolls that
	// message to the top of the view and flashes it. A drag selecting the quote's words quotes them again instead.
	useEffect(() => {
		const goToQuote = (quote: Element) => {
			const from = quote.closest(MESSAGES);
			const target = findMessageByText(quote.textContent ?? "", paneOf(anchor.current), from);
			if (target !== null) goTo(target);
		};
		const onClick = (event: MouseEvent) => {
			const target = event.target instanceof Element ? event.target : null;
			const quote = target?.closest(QUOTED) ?? null;
			if (quote === null || paneOf(quote) !== paneOf(anchor.current)) return;
			const selection = window.getSelection();
			if (selection !== null && !selection.isCollapsed && quote.contains(selection.anchorNode)) return;
			goToQuote(quote);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			const target = event.target instanceof Element ? event.target : null;
			const quote = target?.matches(QUOTED) === true ? target : null;
			if (quote === null || paneOf(quote) !== paneOf(anchor.current)) return;
			event.preventDefault();
			goToQuote(quote);
		};
		document.addEventListener("click", onClick);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("click", onClick);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, []);

	// A quote reference in a bubble is a control to the keyboard and to a screen reader (Enter or Space goes to its
	// message too): the transcript draws it as a plain blockquote, so the plugin names it as a button as rows draw.
	const goToLabel = t("goToMessage");
	useEffect(() => {
		const mark = (root: ParentNode) => {
			const quotes = root instanceof Element && root.matches(QUOTED) ? [root] : root.querySelectorAll(QUOTED);
			for (const quote of quotes) {
				if (quote.getAttribute(QUOTE_LINK) === goToLabel) continue;
				quote.setAttribute(QUOTE_LINK, goToLabel);
				quote.setAttribute("role", "button");
				quote.setAttribute("tabindex", "0");
				quote.setAttribute("title", goToLabel);
			}
		};
		mark(document);
		const observer = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				for (const node of mutation.addedNodes) if (node instanceof Element) mark(node);
			}
		});
		observer.observe(document.body, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, [goToLabel]);

	// A reply arrow under every committed message the reader sent in this composer's pane: a small button that quotes
	// the whole bubble into the draft, as selecting all its words does. The button is this component's, drawn through a
	// portal into a host inside the message, kept as the list draws rows and lets them go.
	useEffect(() => {
		let tracked: readonly ReplyAction[] = [];
		const sync = () => {
			const element = anchor.current;
			if (element === null) return;
			const pane = paneOf(element);
			const scope: ParentNode = pane ?? document;
			const kept: ReplyAction[] = [];
			let changed = false;
			for (const message of scope.querySelectorAll(OWN)) {
				if (paneOf(message) !== pane || message.closest("[data-transcript-handed-row]") !== null) continue;
				if (messageQuote(message) === null) continue;
				const previous = tracked.find((target) => target.message === message);
				if (previous !== undefined) {
					if (previous.host.parentElement !== message) message.append(previous.host);
					kept.push(previous);
					continue;
				}
				const host = document.createElement("div");
				host.setAttribute("data-quote-reply-actions", "");
				message.append(host);
				let id = targetIds.current.get(message);
				if (id === undefined) {
					id = nextTargetId.current;
					nextTargetId.current += 1;
					targetIds.current.set(message, id);
				}
				kept.push({ id, message, host });
				changed = true;
			}
			if (kept.length !== tracked.length) changed = true;
			for (const previous of tracked) {
				if (!kept.includes(previous)) previous.host.remove();
			}
			tracked = kept;
			if (changed) setTargets(kept);
		};
		sync();
		const observer = new MutationObserver((mutations) => {
			for (const mutation of mutations) {
				for (const node of mutation.addedNodes) {
					if (node instanceof Element && (node.matches(OWN) || node.querySelector(OWN) !== null)) {
						sync();
						return;
					}
				}
				for (const node of mutation.removedNodes) {
					if (
						node instanceof Element &&
						tracked.some(
							(target) => node === target.message || node.contains(target.message) || node === target.host,
						)
					) {
						sync();
						return;
					}
				}
			}
		});
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			for (const target of tracked) target.host.remove();
			tracked = [];
		};
	}, []);

	// A chip that leaves the draft (the card's ×, Backspace, a send) drops its source and its highlight.
	useEffect(() => {
		const id = chip?.id;
		const previous = lastChip.current;
		lastChip.current = id;
		if (previous !== undefined && previous !== id) {
			sources.delete(previous);
			syncHighlight();
		}
	}, [chip]);

	// Words typed before the quote (a press in the field can put the caret before the hidden chip) put the quote back
	// in front: the reply always follows the quote, so the sent message carries the quote first. The caret goes to the
	// end of what is written.
	useEffect(() => {
		if (chipOffset <= 0) return;
		const chip = selectReplyChip(actions.getValue());
		if (chip === undefined) return;
		actions.insert([], { at: { start: chipOffset, end: chipOffset + 1 }, reason: "imperative-action" });
		actions.insert(chip, { at: { start: 0, end: 0 }, reason: "imperative-action" });
		actions.focus({ at: "end" });
	}, [chipOffset, actions]);

	// On a phone the on-screen keyboard takes the lower part of the window: while the reply card is open the composer
	// stays in view above it. Where the browser shrinks the layout viewport for the keyboard (Android), nothing moves;
	// where the keyboard lies over it (iOS), the panel lifts by the overlap. The field is also scrolled into view in any
	// scroller it sits in (a phone's session strip scrolls its views).
	useEffect(() => {
		if (chip === undefined) return;
		const adjust = () => {
			const frame = field.current;
			const panelElement = panel.current;
			if (frame === null || panelElement === null) return;
			const viewport = window.visualViewport;
			const overlap =
				viewport === null || viewport === undefined
					? 0
					: Math.max(0, window.innerHeight - (viewport.offsetTop + viewport.height));
			panelElement.style.marginBlockEnd = overlap > 0 ? `${overlap}px` : "";
			frame.scrollIntoView({ block: "nearest" });
		};
		adjust();
		const viewport = window.visualViewport;
		viewport?.addEventListener("resize", adjust);
		viewport?.addEventListener("scroll", adjust);
		window.addEventListener("resize", adjust);
		return () => {
			viewport?.removeEventListener("resize", adjust);
			viewport?.removeEventListener("scroll", adjust);
			window.removeEventListener("resize", adjust);
			if (panel.current !== null) panel.current.style.marginBlockEnd = "";
		};
	}, [chip]);

	// Hides the pill and forgets the range it would quote.
	const hidePill = useCallback(() => {
		selected.current = null;
		placed.current = null;
		setPill(null);
	}, []);

	// Places the pill clear of the selection: above its first line, below its last line when the top of the view has no
	// room for it, and, for a selection taller than the view (no room on either side), above the last of its lines on
	// screen, so the pill keeps its place in view. False when no line of the selection is on screen.
	const placePill = useCallback((range: Range): boolean => {
		// The visible part of the window: the visual viewport, clear of an on-screen keyboard.
		const viewport = window.visualViewport;
		const visibleTop = viewport?.offsetTop ?? 0;
		const visibleBottom = visibleTop + (viewport?.height ?? window.innerHeight);
		const onScreen = (line: DOMRect) => line.bottom > visibleTop && line.top < visibleBottom;
		const fitsAbove = (line: DOMRect) => onScreen(line) && line.top - visibleTop >= PILL_ROOM;
		const fitsBelow = (line: DOMRect) => onScreen(line) && visibleBottom - line.bottom >= PILL_ROOM;
		// A range's rects: one per line of text (those of an empty line are dropped).
		const lines = Array.from(range.getClientRects()).filter((line) => line.width > 0 || line.height > 0);
		if (lines.length === 0) {
			const only = range.getBoundingClientRect();
			if (only.width === 0 && only.height === 0) return false;
			lines.push(only);
		}
		// The pill hangs off the whole selection: its first line above, else its last line below. A selection taller than
		// the view has room on neither side, so it hangs off the last line on screen instead.
		const first = lines[0] as DOMRect;
		const last = lines[lines.length - 1] as DOMRect;
		let anchor: DOMRect;
		let below: boolean;
		if (fitsAbove(first)) {
			anchor = first;
			below = false;
		} else if (fitsBelow(last)) {
			anchor = last;
			below = true;
		} else {
			const shown = lines.filter(onScreen);
			const tail = shown[shown.length - 1];
			if (tail === undefined) return false;
			if (fitsAbove(tail)) below = false;
			else if (fitsBelow(tail)) below = true;
			// Neither side has room (an on-screen keyboard right under the selection): no pill.
			else return false;
			anchor = tail;
		}
		const x = Math.max(50, Math.min(window.innerWidth - 50, anchor.left + anchor.width / 2));
		const y = below ? anchor.bottom + PILL_GAP : anchor.top - PILL_GAP;
		const previous = placed.current;
		if (previous !== null && previous.x === x && previous.y === y && previous.below === below) return true;
		const next = { x, y, below };
		placed.current = next;
		setPill(next);
		return true;
	}, []);

	// Reads the selection: the pill shows for text wholly inside one message (an answer or a bubble) of this composer's
	// own pane. A collapsed selection leaves the pill where it is: moving the pointer onto it (the prompt keeping the
	// focus) can collapse the selection before the press comes, and the pill quotes the range it remembered. A selection
	// elsewhere (the prompt, another pane's message) hides it.
	const readSelection = useCallback(() => {
		const element = anchor.current;
		const selection = window.getSelection();
		if (element === null) return;
		if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return;
		const range = selection.getRangeAt(0);
		if (!range.toString().trim()) return;
		const message = messageOf(range);
		if (message === null || paneOf(message) !== paneOf(element)) {
			hidePill();
			return;
		}
		if (!placePill(range)) return;
		selected.current = range.cloneRange();
	}, [hidePill, placePill]);

	useEffect(() => {
		const onScroll = () => {
			const range = selected.current;
			if (placed.current === null || range === null) return;
			if (!range.startContainer.isConnected || !placePill(range)) hidePill();
		};
		// A press anywhere but the pill puts it away (the press may also start a new selection, which shows it anew).
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target instanceof Element ? event.target : null;
			if (target?.closest("[data-quote-reply-pill]") != null) return;
			if (placed.current !== null || selected.current !== null) hidePill();
		};
		document.addEventListener("selectionchange", readSelection);
		document.addEventListener("pointerdown", onPointerDown, true);
		window.addEventListener("scroll", onScroll, true);
		window.addEventListener("resize", onScroll);
		return () => {
			document.removeEventListener("selectionchange", readSelection);
			document.removeEventListener("pointerdown", onPointerDown, true);
			window.removeEventListener("scroll", onScroll, true);
			window.removeEventListener("resize", onScroll);
		};
	}, [hidePill, placePill, readSelection]);

	// Puts the reply chip for `message` quoting `markdown` at the draft's start (replacing an earlier reply chip in
	// place), remembers its source for the highlight and the card's jump, and puts the caret at the end of what is
	// written.
	const insertReply = useCallback(
		(message: Element, markdown: string, range: Range) => {
			if (markdown === "") return;
			const value = actions.getValue();
			const existing = selectReplyChip(value);
			const offset = replyChipOffset(value);
			const id = `${REPLY_CHIP_PREFIX}${crypto.randomUUID()}`;
			const next: ReplyChip = { kind: "quote", id, label: labelOf(markdown), text: markdown };
			if (existing !== undefined) sources.delete(existing.id);
			sources.set(id, { range: range.cloneRange(), element: message, name: sourceName(message) });
			syncHighlight();
			actions.insert(next, {
				at: offset >= 0 ? { start: offset, end: offset + 1 } : { start: 0, end: 0 },
				reason: "imperative-action",
			});
			actions.focus({ at: "end" });
		},
		[actions],
	);

	// Quotes the selection (the pill over it).
	const quote = useCallback(() => {
		const range = selected.current;
		if (range === null || !range.startContainer.isConnected) return;
		const message = messageOf(range);
		if (message === null) return;
		insertReply(message, quoteMarkdown(range.toString(), inCodeBlock(range)), range);
		window.getSelection()?.removeAllRanges();
		hidePill();
	}, [hidePill, insertReply]);

	// Quotes a whole message bubble (its reply arrow under the reader's own message).
	const quoteTarget = useCallback(
		(message: Element) => {
			const source = messageQuote(message);
			if (source === null) return;
			insertReply(message, source.markdown, source.range);
			window.getSelection()?.removeAllRanges();
			hidePill();
		},
		[hidePill, insertReply],
	);

	// Drops the quote (the card's ×): removes the chip from the draft, leaving the words written.
	const remove = useCallback(() => {
		const offset = replyChipOffset(actions.getValue());
		if (offset >= 0) {
			actions.insert([], { at: { start: offset, end: offset + 1 }, reason: "imperative-action" });
		}
		actions.focus({ at: "end" });
	}, [actions]);

	const go = useCallback(() => {
		if (chip !== undefined) goToSource(chip, paneOf(anchor.current));
	}, [chip]);
	const called =
		sourceCalled === undefined
			? t("replyingTo")
			: sourceCalled === null
				? t("replyingToMessage")
				: t("replyingToName", sourceCalled);

	return (
		<>
			<span ref={anchor} hidden data-quote-reply-anchor="" />
			{cardHost !== null && chip !== undefined
				? createPortal(
						<div className={styles.card} data-quote-reply-card="">
							<span className={styles.bar} aria-hidden="true" />
							<button
								type="button"
								className={styles.body}
								aria-label={t("goToMessage")}
								title={t("goToMessage")}
								onMouseDown={keepFocus}
								onClick={go}
							>
								<span className={styles.eyebrow}>
									<ReplyIcon size={12} />
									<span>{called}</span>
								</span>
								<span className={styles.snippet}>{collapse(chip.text)}</span>
							</button>
							<button
								type="button"
								className={styles.close}
								aria-label={t("removeQuote")}
								title={t("removeQuote")}
								onMouseDown={keepFocus}
								onClick={remove}
							>
								<CloseIcon size={14} />
							</button>
						</div>,
						cardHost,
					)
				: null}
			{pill !== null
				? createPortal(
						<button
							type="button"
							className={styles.pill}
							style={{ left: pill.x, top: pill.y }}
							data-below={pill.below ? "" : undefined}
							data-quote-reply-pill=""
							onMouseDown={keepFocus}
							onClick={quote}
						>
							<ReplyIcon size={14} />
							<span>{t("quote")}</span>
						</button>,
						document.body,
					)
				: null}
			{targets.map((target) =>
				createPortal(
					<button
						type="button"
						className={styles.action}
						aria-label={t("quote")}
						title={t("quote")}
						data-quote-reply-action=""
						onMouseDown={keepFocus}
						onClick={() => quoteTarget(target.message)}
					>
						<ReplyIcon size={14} />
					</button>,
					target.host,
					target.id,
				),
			)}
		</>
	);
}
