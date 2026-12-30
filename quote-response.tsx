// The quote response part of a composer. Selecting text inside an answer floats a "Quote" pill beside the selection;
// pressing it puts a reply chip in the draft and draws the "Replying to Pi" card at the top of the composer's field,
// keeping the quoted passage softly highlighted in the answer. Pressing the card goes to the quoted message; its ×
// drops the quote and keeps the reply. Sending is the composer's own: the chip becomes a Markdown blockquote in its
// own paragraph, and the bubble shows it as a quote reference.
//
// The chip is the reply's data: the transcript's own quote chip (`kind: "quote"`), so undo, Backspace-removal, the
// draft kept across page loads and the send all work as for a quoted whole answer. The plugin's CSS hides it in the
// field and draws the card in its place.

import { Composer, type ComposerValue } from "@earendil-works/elanor-react";
import { CloseIcon, createPortal, ReplyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { collapse, isReplyChip, labelOf, quoteMarkdown, REPLY_CHIP_PREFIX, type ReplyChip } from "./quote-markdown.ts";
import "./quote-response.css";
import styles from "./quote-response.module.css";

/** Where the pill sits: viewport coordinates of the point it is anchored to, and whether it hangs below the selection. */
type Placement = { readonly x: number; readonly y: number; readonly below: boolean };

/** The answer each live reply chip quotes: the selection's range in the answer, and the answer's element. */
const sources = new Map<string, { readonly range: Range; readonly element: Element | null }>();

/** The CSS Custom Highlight's name: the quoted passage marked while its reply is open. */
const HIGHLIGHT = "quote-response-source";

/** The attribute that flashes the quoted message after a press on the card. */
const FLASH = "data-quote-response-flash";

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

/** The answer `range` selects within, when the whole selection lies inside one answer. */
function answerOf(range: Range): Element | null {
	const start = elementOf(range.startContainer);
	const end = elementOf(range.endContainer);
	const answer = start?.closest("[data-transcript-answer]") ?? null;
	return answer !== null && end !== null && answer.contains(end) ? answer : null;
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

/** The answer in `pane` whose text holds the start of `text`: where the card goes when its range is gone (a reload). */
function findAnswerByText(text: string, pane: Element | null): Element | null {
	const needle = collapse(text).slice(0, 48);
	if (needle === "") return null;
	const scope: ParentNode = pane ?? document;
	for (const answer of scope.querySelectorAll("[data-transcript-answer]")) {
		if (collapse(answer.textContent ?? "").includes(needle)) return answer;
	}
	return null;
}

/** Scrolls the quoted message to the top of the view and flashes it. */
function goToSource(chip: ReplyChip, pane: Element | null): void {
	const remembered = sources.get(chip.id)?.element ?? null;
	const target = remembered?.isConnected === true ? remembered : findAnswerByText(chip.text, pane);
	if (target === null) return;
	const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
	flash(target);
}

/** A press on a control of the card or the pill leaves the focus (and the caret) in the field, and keeps the selection. */
function keepFocus(event: { preventDefault(): void }): void {
	event.preventDefault();
}

/**
 * The composer's quote response part. Drawn inside the composer's root (Elanor's `Composer.Root`), so it reads and
 * writes the draft through Elanor's own composer actions: the chip is inserted at the draft's start, replaced when a
 * second passage is quoted, and removed by the card's ×.
 */
export function QuoteResponse() {
	const { t } = useMessages(messages);
	const actions = Composer.useActions<ReplyChip>();
	const chip = Composer.useValue<ReplyChip, ReplyChip | undefined>(selectReplyChip);
	const chipOffset = Composer.useValue<ReplyChip, number>(replyChipOffset);
	const anchor = useRef<HTMLSpanElement>(null);
	const field = useRef<HTMLElement | null>(null);
	const panel = useRef<HTMLElement | null>(null);
	const [cardHost, setCardHost] = useState<HTMLElement | null>(null);
	const [pill, setPill] = useState<Placement | null>(null);
	const selected = useRef<Range | null>(null);
	const placed = useRef<Placement | null>(null);
	const lastChip = useRef<string | undefined>(undefined);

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
		host.setAttribute("data-quote-response-host", "");
		frame.insertBefore(host, frame.firstChild);
		setCardHost(host);
		return () => {
			field.current = null;
			panel.current = null;
			host.remove();
			setCardHost(null);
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

	// Places the pill at `range`'s last line (above it, or below near the top of the viewport): false when that line is
	// not on screen.
	const placePill = useCallback((range: Range): boolean => {
		const rects = range.getClientRects();
		const last = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect();
		if (last === undefined || (last.width === 0 && last.height === 0)) return false;
		// The visible part of the window: the visual viewport, clear of an on-screen keyboard.
		const viewport = window.visualViewport;
		const visibleTop = viewport?.offsetTop ?? 0;
		const visibleBottom = visibleTop + (viewport?.height ?? window.innerHeight);
		if (last.bottom < visibleTop || last.top > visibleBottom) return false;
		const x = Math.max(50, Math.min(window.innerWidth - 50, last.left + last.width / 2));
		// The pill is about 30px tall: it goes above the selection, below it near the top of the view, and is not shown
		// when neither side has room (the keyboard right under the selection).
		const roomAbove = last.top - 10 - visibleTop >= 34;
		const roomBelow = visibleBottom - (last.bottom + 10) >= 34;
		if (!roomAbove && !roomBelow) return false;
		const below = last.top - visibleTop < 60 ? roomBelow : !roomAbove;
		const y = below ? last.bottom + 10 : last.top - 10;
		const previous = placed.current;
		if (previous !== null && previous.x === x && previous.y === y && previous.below === below) return true;
		const next = { x, y, below };
		placed.current = next;
		setPill(next);
		return true;
	}, []);

	// Reads the selection: the pill shows for text wholly inside one answer of this composer's own pane. A collapsed
	// selection leaves the pill where it is: moving the pointer onto it (the prompt keeping the focus) can collapse the
	// selection before the press comes, and the pill quotes the range it remembered. A selection elsewhere (the prompt,
	// another pane's answer) hides it.
	const readSelection = useCallback(() => {
		const element = anchor.current;
		const selection = window.getSelection();
		if (element === null) return;
		if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return;
		const range = selection.getRangeAt(0);
		if (!range.toString().trim()) return;
		const answer = answerOf(range);
		if (answer === null || paneOf(answer) !== paneOf(element)) {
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
			if (target?.closest("[data-quote-response-pill]") != null) return;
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

	// Quotes the selection: a reply chip at the draft's start (replacing an earlier reply chip in place), the source
	// remembered for the highlight and the card's jump, the caret at the end of what is written.
	const quote = useCallback(() => {
		const range = selected.current;
		if (range === null || !range.startContainer.isConnected) return;
		const answer = answerOf(range);
		if (answer === null) return;
		const markdown = quoteMarkdown(range.toString(), inCodeBlock(range));
		if (markdown === "") return;
		const value = actions.getValue();
		const existing = selectReplyChip(value);
		const offset = replyChipOffset(value);
		const id = `${REPLY_CHIP_PREFIX}${crypto.randomUUID()}`;
		const next: ReplyChip = { kind: "quote", id, label: labelOf(markdown), text: markdown };
		if (existing !== undefined) sources.delete(existing.id);
		sources.set(id, { range: range.cloneRange(), element: answer });
		syncHighlight();
		actions.insert(next, {
			at: offset >= 0 ? { start: offset, end: offset + 1 } : { start: 0, end: 0 },
			reason: "imperative-action",
		});
		actions.focus({ at: "end" });
		window.getSelection()?.removeAllRanges();
		hidePill();
	}, [actions, hidePill]);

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

	return (
		<>
			<span ref={anchor} hidden data-quote-response-anchor="" />
			{cardHost !== null && chip !== undefined
				? createPortal(
						<div className={styles.card} data-quote-response-card="">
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
									<span>{t("replyingTo")}</span>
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
							data-quote-response-pill=""
							onMouseDown={keepFocus}
							onClick={quote}
						>
							<ReplyIcon size={14} />
							<span>{t("quote")}</span>
						</button>,
						document.body,
					)
				: null}
		</>
	);
}
