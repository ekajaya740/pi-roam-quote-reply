## [0.2.0]

### Added

- Reply to any message: select text in an assistant's answer or a chat bubble; the reply card names who is quoted
  ("Replying to Pi", or the bubble's sender).
- A reply arrow under each message you sent quotes the whole bubble into the composer card ("Replying to You").
- Go to the quoted message from a sent reply: press the quote reference in the message bubble to scroll the quoted
  message to the top of the view and flash it (Enter or Space on it from the keyboard too). It finds the message by its
  words, also after a reload.

### Changed

- Renamed the package and repository to `pi-roam-quote-reply`, and the plugin to `ekajaya.quote-reply`
  ("Quote Reply").

### Fixed

- The **Quote** pill hangs clear of the selection: above its first line (not over the last line, inside the
  highlighted words), below the selection when the top of the view has no room, and above the last line on screen for a
  selection taller than the view.

## [0.1.0]

### Added

- Quote part of an answer: select text, press the floating **Quote** pill, and a **Replying to Pi** card appears at the
  top of the composer.
- Pressing the card scrolls back to the quoted message and flashes it; its × drops the quote and keeps the reply.
- The quoted passage stays highlighted while the reply is open.
- On send, the quote goes out as a Markdown blockquote and shows as a quote reference in the message bubble.
- Phone: while the reply card is open the composer stays in view above the on-screen keyboard (the field scrolls into view
  and the panel lifts by the keyboard's overlap where the keyboard lies over the page); the Quote pill stays inside the
  visible part of the window.
- Colours follow Pi Roam's light and dark themes (semantic tokens, the theme's information colour for the accent bar,
  source highlight and flash).
