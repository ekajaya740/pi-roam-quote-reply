// The selection's text as quote Markdown and the card's label: pure functions, no DOM.
import assert from "node:assert/strict";
import { it } from "node:test";
import { collapse, isReplyChip, labelOf, quoteMarkdown, REPLY_CHIP_PREFIX } from "../quote-markdown.ts";

it("keeps a selection's lines and trims its ends", () => {
	assert.equal(quoteMarkdown("  one\n  two  \n\nthree\n", false), "one\n  two  \n\nthree");
	assert.equal(quoteMarkdown(" \n\t ", false), "");
});

it("fences a selection inside a code block, longer than any backtick run in it", () => {
	assert.equal(quoteMarkdown("const a = 1;", true), "```\nconst a = 1;\n```");
	assert.equal(quoteMarkdown("use ``` here", true), "````\nuse ``` here\n````");
});

it("collapses whitespace to one line and cuts a label", () => {
	assert.equal(collapse(" a\n b\tc "), "a b c");
	assert.equal(labelOf("a\nb c", 3), "a b…");
	assert.equal(labelOf("short"), "short");
});

it("knows a reply chip by its id and kind", () => {
	assert.ok(isReplyChip({ kind: "quote", id: `${REPLY_CHIP_PREFIX}1` }));
	assert.ok(!isReplyChip({ kind: "quote", id: "quote:a:1700000000000" }), "a whole-answer quote chip");
	assert.ok(!isReplyChip({ kind: "paste", id: `${REPLY_CHIP_PREFIX}1` }));
});
