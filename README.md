# Quote Response

Quote part of an answer to reply to it. Select text inside an assistant's answer in Pi Roam and a small **Quote** pill
floats over the selection. Press it and a **Replying to Pi** card appears at the top of the composer with the quoted
snippet. Type your reply below it and send.

- The quoted passage stays softly highlighted in the answer while your reply is open.
- Press the card (anywhere but its ×) to scroll back to the quoted message; it flashes.
- Press × (or Backspace in the empty field) to drop the quote and keep what you typed.
- On send, the quote goes out as a Markdown blockquote (every line `> `, blank lines `>`), and your message bubble
  shows it as a quote reference above your words.
- Works in the coding app's session frame, the session's own view and a subagent's pane; each composer quotes into its
  own conversation. Nothing shows for a reader without Send.

The plugin is web-only: one composer part (`slot: "below"`), no server, no agent tool.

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
