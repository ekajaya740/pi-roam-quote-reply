# Quote Reply

Quote part of a message to reply to it, in Pi Roam. Select text inside any message — an assistant's answer or a chat
bubble — and a small **Quote** pill floats over the selection. Press it and a **Replying to …** card appears at the top
of the composer with the quoted snippet. Type your reply below it and send.

## What it does

- **The Quote pill**: selecting text wholly inside one message (an answer or a chat bubble) floats a pill over the
  selection (an inverse pill with a reply icon). It stays within the visible part of the window, clear of an on-screen
  keyboard, and hides when a press lands elsewhere.
- **Reply arrow under your own messages**: a small reply arrow sits under each message you sent; pressing it quotes the
  whole bubble (its paragraphs as lines) into the composer card, naming you ("Replying to You"), as selecting all its
  words does.
- **The "Replying to …" card**: a surface card at the top of the composer's field — 3px accent bar, the eyebrow (the
  agent's answer as "Replying to Pi", a chat bubble by its sender's name or "Replying to message"), the quoted snippet
  (two lines), and a ×. The quoted passage stays softly highlighted in the message while the reply is open.
- **Go to the message**: press the card (anywhere but its ×) to scroll the quoted message to the top of the view; it
  flashes with an accent wash. After a reload it finds the message by its text.
- **Go to the quoted message from the reply**: press the quote reference at the top of a sent message bubble to scroll
  the message it quotes to the top of the view; it flashes with an accent wash. It finds the message by its words, also
  after a reload, and it is a button to the keyboard too (Tab to it, then Enter or Space). Selecting text inside it
  still quotes it.
- **Drop the quote**: × removes the quote and keeps what you typed. Backspace in the empty field removes it too.
- **Send**: the quote goes out as a Markdown blockquote in its own paragraph (every line `> `, blank lines `>`),
  before your reply; the message bubble shows it as a quote reference above your words. A selection wholly inside a
  code block is fenced inside the quote.
- **Phone**: while the reply card is open the composer stays in view above the on-screen keyboard; the pill is placed
  against the visual viewport.
- **Theme**: the colours follow Pi Roam's light and dark themes (semantic tokens; the theme's information colour for
  the accent bar, the source highlight and the flash).
- Works in the coding app's session frame, the session's own view and a subagent's pane; each composer quotes into its
  own conversation. Nothing shows for a reader without Send.

The plugin is web-only: one composer part (`slot: "below"`), no server, no agent tool. The quote is the transcript's
own quote chip (`kind: "quote"`), so undo, Backspace-removal, the draft kept across page loads and the send all work as
for a quoted whole answer; the plugin hides the chip in the field and draws the card in its place.

## Install

In Pi Roam: **Plugins → Add plugin** → `git:github.com/ekajaya740/pi-roam-quote-reply`, or from a terminal:

```sh
pi-roam plugin install git:github.com/ekajaya740/pi-roam-quote-reply
```

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the component test in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN`
names one it doesn't find by itself).
