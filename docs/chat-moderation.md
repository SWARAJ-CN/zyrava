# Chat language moderation

## How messages flow

The composer checks the active draft locally on every change. Send and Enter share the same guard. A blocked draft stays editable, including its caption, attachment and reply. The user can select a match when normalization preserves its position. The edit dialog uses the same check. Typing sends only a conversation ID. No text goes to a third-party classifier or to the API for preview.

The Express API independently checks every submitted message, reply, caption and edit. The message service checks membership, then runs the full policy before duplicate lookup, attachment claim or message creation. The edit service runs the policy before updating a message. A rejection returns HTTP 422 and a public safety reason. Only a successful write can trigger message delivery. Socket.IO accepts typing events with a single conversation ID and has no incoming message-write event.

Local warnings never create a server report. On a server block, the existing moderation report records metadata, including the category, without the message. A language rejection removes the optimistic bubble and restores the draft for the same account and conversation. If the user has already started another draft, the rejected text returns after they send or clear the newer one. Server-rejected uploads are discarded and may need to be attached again. Drafts are in memory only.

## Coverage

The dictionaries cover English, Malayalam, Tamil, Hindi, Bengali, Kannada, Telugu, Marathi, Gujarati, Punjabi, Urdu, Arabic, Spanish, French, German, Portuguese, Russian, Indonesian, Vietnamese, Turkish, Chinese, Japanese, Korean, Assamese, Odia, Nepali, Sinhala, Persian, Hebrew, Malay, Filipino/Tagalog, Thai, Italian, Dutch, Polish, Ukrainian, Greek, Romanian, Hungarian, Czech, Slovak, Swedish, Norwegian, Danish, Finnish, Serbian, Croatian, Bulgarian, Catalan, Swahili, Afrikaans, Zulu, Azerbaijani, Georgian, Armenian, Lithuanian, Latvian, Estonian, Slovenian and Albanian.

One set of indexes is built when each module loads. The matcher checks all languages regardless of interface locale. It uses Unicode NFKC, lowercasing, removal of invisible formatting, Arabic letter normalization, selected lookalikes, Latin accent folding, digit substitutions, repeated letters and bounded searches for separated spelling. Indic vowel signs remain meaningful. Matching never changes the accepted message. Romanized slang and intentional misspellings are explicit vocabulary entries. Phrases and limited context rules cover direct threats, slurs, harassment and requests for intimate images. Selected continuous-script terms can match inside longer sequences.

Coverage depends on the entries and local context rules. The matcher cannot infer every dialect, euphemism, quoted insult or novel spelling. Ordinary names and cross-language homonyms can also be flagged. Review new terms with fluent speakers, especially short words and terms with benign meanings. Add negative test cases for names, benign conversation, safety advice and refusals.

## Updating the rules

1. Edit the API's `src/moderation/profanity-terms.js`. Add space-separated entries to an existing language, or add a language code and a new list. Join words of a phrase with hyphens. Include native spellings and common transliterations. Avoid blanket rules for identities or short ambiguous terms.
2. Add positive and negative examples to `tests/profanity.test.js`. For a new language, add a representative message to the language coverage test. Update context-sensitive image request rules in `src/moderation/intimate.js` when needed.
3. In the API checkout run `node --test tests/profanity.test.js tests/chat-moderation.test.js tests/chat-language-paths.test.js`.
4. With the API and web repositories side by side as `zyrava-server` and `zyrava`, run the following in the web checkout.

```sh
node scripts/sync-chat-moderation.mjs
node scripts/sync-chat-moderation.mjs --check
node --test tests/chat-moderation.test.mjs
npm run build
```

Ship the generated `lib/chat-moderation/*.mjs` files with the frontend. Production builds of either project run independently. The parity test compares the snapshot when both checkouts are present. Deploy the API first so older browser and PWA versions still receive enforcement. The browser snapshot provides immediate feedback and cannot approve a message on the server.
