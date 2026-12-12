# Changes

## Unreleased (API 1, rules rev 5)

POST /api/voice {path, mime, session} and POST /api/voice/raw?path=&mime=&session= (empty body) behind feature voice.send (core voice-path,
next to voice.raw): path is the value of an already uploaded attachment from /api/upload/raw (attachments/ID/name; outside the attachments
folder 400), the hub reads the file itself, so a recording that goes both as an attachment and for transcription is uploaded once. No model
in this form (redo stays by body). Clients: 400 on path falls back to sending the body; without the feature nothing changes.

Unread Space pages (module hubbahub-space 0.22.0, feature space.pages.unread; v1.js unchanged): snapshot key space_pages_unread —
the number of pages whose rev is above the one the owner has seen; POST /api/space/pages/seen {id | name | slug} answers
space_pages_seen {ok, unread} and marks the page's current rev. 400/404/403 are final: the client drops the mark silently. The hub
gives a number, not a list: which page is unread the client keeps itself (the rev it marked on open, per hub), and it does not send
a waiting mark for a page edited after it was seen (the body carries no rev). iPhone and Mac: hub-ios branch task/cc-space-pages-unread.

POST /api/voice/stream (core PR #655, Plugin API 1.36) behind feature voice.stream: body {id, seq, mime audio/L16;rate=16000;channels=1,
data, final, session}, answer voice_stream {text, done}, 409 {error, seq} for a chunk ahead; without the feature clients record whole
(/api/voice or /api/voice/raw). The feature is a name in features, like voice.raw — not a key of snapshot.voice.

Every path the clients on main call is now in the contract (31 requests; v1.js unchanged). Core: POST /api/away, /api/owner/back,
/api/interrupt, /api/session/compact|reload|remove, /api/question/dismiss, /api/tools (answer action: {ok} or {error}),
GET /api/send/receipt (API 1.29; older cores 400/404/405 — no receipt, a resend with the same client_id is safe). Modules, each optional
behind its feature: accounts/use, session/rename|wake, client/theme, presence/location, quick-route, screencast/send|status,
telemetry/input (core PR input-routed not merged: no feature on the live hub), todo/done, usage/cycles, ask (POST, GET) and
ask/source (ask.feed), voice/save and voice/status (voice.send_async), upload/forget, refresh (client-misc), auto-away/active,
podcast/chapters, todo-own/later (POST and GET, todo.later). New request keys: answer (the form in answers) and note.
Found while writing it down: iOS warmAsk sends POST /api/ask {session, warm} and resolveAskSource the old form without job —
feed-ask 0.3.0 answers 400 to both; iOS/Mac send no force and rid in presence/location; Android sends no client/theme,
upload/forget or refresh and does not read usage/cycles.
Fixed in hub-ios cfef4049e: iPhone and Mac send POST /api/ask only {session, question, client_id} (no warm-up) and open
GET /api/ask/source only by {job, n, digest}; the notes of both requests now describe that.

Inbox takeover and hold term in the contract (hub-plugin-teams docs/inbox-management.md; v1.js unchanged; contract inbox_protocol):
draft_control action takeover {id, rid, inbox token, editor} answers draft_state with the same id and rid, held true, holder = editor,
edit_version + 1 (the displaced client's token is stale; it keeps its text and may take back only with its own takeover); refusal is
draft_control_failed {id, rid, error}. Offer "Continue here" only when the collector's config post says inbox_protocol.takeover: true.
Hold term inbox_hold_ttl (config post; default 1800 s, 0 = none): at expiry the collector clears the hold, edit_version + 1 and posts
draft_state reason expired, rid expired:N:id, held false for every open item of the conversation; the former holder must hold again
before sending. Clients that know nothing of it keep working (stale Send gets send_blocked with a fresh token).

Delete a To-do item (module hubbahub-todo-own, feature todo.dismiss; v1.js unchanged): POST /api/todo/dismiss {id} answers
200 {ok: true, dismissed: id}; a repeat and an unknown id are ok too, 400 without id, 403 for a non-owner, 503 while the
module starts. The item leaves snapshot.todo and the postponed list for good and does not go to todo_done; its author gets
no signal. Clients show Delete in the item menu and in multi-select only when the hub declares the feature, hide the row
at once and bring it back when the hub refuses.

Words to a session the hub does not have (core PR #598): POST /api/send to a removed or never-created session answers 202 and
puts the words in the hub's feed as an owner in row with addressed (the name that was written to; contract kinds.in.addressed).
Clients show ordinary ticks, no unsent item, and a service line under the bubble "To Hub — X was removed". Older cores answer
404 "Сессии X нет.": clients offer Dismiss (text back to the composer) instead of Retry. v1.js unchanged.

Space references and notes in the contract (hubbahub-space 0.16.0, v1.js unchanged): snapshot keys space_references (100 newest),
space_references_unread and space_notes (first 30 by rank; rows kind ref|note); GET /api/space/references, /api/space/notes
and /api/space/references/article?id=mN with answers space_references_page, space_notes, space_article. thread (feature
space.references.thread) — event numbers of the author's feed: the owner's words sent with ref and the session's reply to
them. POST /api/send takes ref (note nN or reference mN id, string up to 128 chars, like todo; longer is 400). cards (feature
space.references.cards) — [qN] on references, notes and the article. GET /api/space/question?id=qN (owner only: 403; 400
id; 404 unknown) → {id, session, request_id, ts, questions with options, state open|answered|closed, how, answer
[{question, choice, comment, text}], why, closed_ts}. tools/check.mjs checks these live answers when the hub declares the features.

To-do "in progress" taken by a reply (features todo.progress.reply, module todo-own 0.31.1): a todo[] row may carry
progress_by "reply" and progress_msg (the mN of the owner's reply) on top of state "progress" — clients keep the row in the
grey progress group, out of the waiting count. Graph of links (feature todo.linked, same module): todo[] and notifications[]
rows may carry linked [qN|pN…] — nodes (a card qN, an Inbox post pN) whose answer also extinguishes this row. The list is a
hint about decisions the module has already made in the same snapshot: a client hides everything linked to a node answered
here at once (card, To-do row, Inbox row), shows one decision once, and rolls back when the hub refuses or the next snapshot
returns the rows. Protected items (money, signature, taxes, health) are the module's call, not the client's. Without the
features clients do not read the fields. contract/v1.json: todo[] gained progress_by, progress_msg, linked; notifications[]
gained linked. v1.js unchanged.

The watch check counts a screencast from the client, sent by the module hubbahub-screencast after its digest (owner: true,
channel mod:hubbahub-screencast), as the owner's message, like a voice message from hubbahub-voice-own. Without the
owner's words its text is the module caption "Скринкаст: <summary>"; clients show the summary under the video
(attachments[].screencast.summary), not as his words. Other mod:* channels stay non-owner. No rule change in v1.js.

GET /api/files answer (answers.files): items[].screenshot — a screen capture, feature files.screenshots (module
hubbahub-files 0.4.0). Media splits images into Screenshots (screenshot true, the owner's and the sessions') and Generated
(the sessions' other images); without the feature clients split as before (by "owner" — uploaded, else generated) and old
clients ignore the field. A client marks a screenshot it attaches itself (auto-shot, pasted screen capture) with
attachments[].screenshot = true in POST /api/send; the core keeps the attachment field as is. Unmarked images count as
screenshots by a mark in the file: XMP exif:UserComment=Screenshot (macOS, iOS) or PNG tEXt Software "hub shot".
tools/check.mjs checks the live answer when the hub declares the feature. v1.js unchanged.

Feed row in: answer_to (qN) and on_behalf ("owner"), feature feed.on_behalf (core PR #498). The core's retelling of the
owner's action on a card ("Ответ владельца на вопрос qN: …", a closed or withdrawn card) is a core row: sender "ядро",
from {kind: "core"}, on_behalf "owner"; the answer itself is the answer row of the same seq. Clients never draw it as
the owner's bubble; on a hub without the feature such a row has sender "владелец" and from {kind: "owner"} — an in row
with answer_to is treated the same way. v1.js unchanged.

POST /api/send body: app (ios | mac | android) and app_version (client version), feature send.app. The hub signs
the owner's message label with the client and version; a core without the feature ignores the fields, so clients
always send them. v1.js unchanged.

snapshot.space_pages (optional, feature space.pages, hubbahub-space 0.2.0) — pages of the space:
rows {id, name, title, kind, size, added_at, updated_at, rev}; the key is present even with no pages.
GET /api/space/page?id=<id> returns the page as a self-contained HTML document; a client reloads an
open page when its rev changes. v1.js unchanged.

snapshot.space_references (optional, feature space.references, hubbahub-space 0.3.0) — "References": the owner's
questions whose answer he has not opened, plus the ones he pinned to come back to. Rows {id "mN" (the question's
message id), session, ts, question (flat text, up to 200 chars), answer {seq, ts, text (flat, up to 300 chars)},
opened (bool), keep (bool)}, newest first, up to 100; the key is present even when empty. "Opened" = the owner's
owner.seen for that session reached answer.seq (read state is per session, so opening a session clears all older
answers in it) or a manual read mark. GET /api/space/references returns {references}; POST /api/space/references/mark
{id, read?, keep?} marks one row (read:true = seen, keep:true = come back to it, keep:false unpins) and returns
{ok, reference}; owner only (403 otherwise), unknown id 404. A client that opens an answer should also send
/api/seen so other clients drop the row. v1.js unchanged.

space_references v2 (feature space.references.v2, hubbahub-space 0.5.0) — the list becomes a mailbox: every answer to an
owner question, not only unopened ones. Rows gain title (up to 80 chars, short wording of the question, made once by a cheap
model; fallback = the first 80 chars of the question without "listen, ..."), question_seq, link ("#/s/<session>?seq=<answer seq>")
and archived (bool, default false); opened:false = unread, keep = star. The snapshot key stays the 100 newest rows; the new
snapshot key space_references_unread (int) counts unread non-archived references over ALL of them. GET /api/space/references
?before=<answer seq>&n=100 returns {references, next, unread}: older page, next = the before for the following page, null at
the end. GET /api/space/references/article?id=mN returns {id, title, question (full), answer (full markdown), attachments
[{path|url, name, kind}] ([] if none), session, answer_seq, answer_ts, question_seq, ts, opened, keep, archived, link}; unknown
id 404. POST /api/space/references/mark takes {id, read?, keep?, archived?} (at least one) and returns {ok, reference}. The
earlier pins (seed) are cleared by the module: keep:false for every reference the owner has not starred himself. v1 fields
are unchanged.

hubbahub-space 0.5.1 changes only WHICH answers become references, not the contract: a reference is any request whose result
is information (an answer, a pick or comparison, a fact check, a recommendation), not only phrased questions; code, deploy,
send and other action requests stay out. A cheap model decides once per turn, the verdict is stored with the reference; a
turn waiting for its verdict shows up only if the old text rules accepted it. Clients need no change.

hubbahub-space 0.6.2 tightens the same filter, contract unchanged: a reference is only an answer that itself contains the
substance. Process reports ("woke the service", "handed it over", "started", "waiting", "taken into work") are not references;
those already shown are archived (hidden, kept by the module), starred and hand-added ones stay. title is now the answer
itself, standing alone: up to 60 chars (aim 45), never cut mid-word, no trailing ellipsis. Clients need no change.

hubbahub-space 0.6.3 adds one more class that is never a reference, contract unchanged: service requests (hub templates and
auto-notices such as "message from ... - sort it out", questions about an Inbox item or a service note, the repeated "name the
one most important thing now"). Those already shown are archived (starred ones stay). Clients need no change.

snapshot.files_port (number, optional) — the port of the hub's "Files" module (8788 by
default; a second hub has its own, HUB_FILES_PORT). Clients build file links
(/raw?path=, /open?path=) on the hub host from settings with this port; without the key
they use their own HUB_FILES_PORT or 8788. v1.js unchanged.

The contract describes the bell keys (both optional). snapshot.notifications —
rows {id, kind blocker|info|inbox, title, body, since, updated, expires, type,
target {kind, id, session, plugin}}; a blocker row of todo-own 0.18.0 (feature
notifications.actions) also carries awaits_reply, request_id, card, tool and
actions [{id, label, kind option|reply|allow|deny|open, question, command, link}],
the buttons the clients show on the notification. snapshot.alerts (feature
push.alerts, Plugin API 1.26) — push reasons {id, key, kind, session, card, title,
body, since, v, sender, urgent}; key is the push hub.key and apns-collapse-id, the
client finds the bell row by it. The push payload carries the same sender as an optional hub.sender
(next to hub.key and hub.kind): for a notice the id of its sender (a session, mod:<name>, ext:<name>,
schedule:<name>, core…), for a question or tool request the session; alerts[].sender is absent for those two.
The clients show it as the second line of the notification when it is not there yet and fall back to the
payload's top-level session when a hub sends no hub.sender. No rule change in v1.js.

A To-do row (snapshot.todo, GET /api/mod/hubbahub-todo-own/open and /later) of todo-own
0.25.0 (feature todo.actions) ends with actions [{id, label, kind later|selfdo, post
{method, path, body, needs}}], ready requests for the row buttons; labels follow the
owner's language (ru, es, else en). There is no "done" action: the client has the
checkbox (POST /api/todo/done). later: POST /api/mod/hubbahub-todo-own/later with body
{id} plus when (text or epoch) chosen by the client (post.needs ["when"]); any row.
selfdo: POST /api/send {session, todo, text} puts the owner's words into the item's
thread and sends them to the author session; only for action and asked rows of a
session that are not in progress, never for review rows or hub blockers. No rule
change in v1.js.

The selfdo action of todo-own 0.26.0 also carries mode "compose" and quote (string): the
client does not send post but puts quote into the item's reply field (below any words
already there, a blank line after it), focuses the field with the cursor at the end and
scrolls to it; the owner adds a comment and sends it himself (the usual reply with todo
set). quote is a Markdown block quote built by the module: the first line is the label in
the owner's language ("> Сделай сам:"), then the title, what and need of the row as
paragraphs. A client that ignores mode keeps sending post as before. Other actions have
neither field. No rule change in v1.js.

The watch check counts a correction of the owner's message, sent by the module
edit-message (POST /api/send/correction, owner: true, channel mod:edit-message), as
the owner's words, like the voice module below. No rule change in v1.js.

The watch check retries the snapshot, the session feeds and the rules file up to
twice on 502, 503, 504 or a network failure, pausing 15 s (20 s after a network
failure; a longer Retry-After up to 60 s is honoured), and reports a problem only
if the hub still refuses. Under heavy machine load the hub answers a feed with 503
when it misses its own deadline, and the next request a few seconds later
succeeds. The check of client calls (contract requests, page and plugin files,
their data requests and streams) retries the same way on 502, 503, 504 and on
silence, waiting longer for the answer on a retry. Other codes are reported at
once, as before. No rule change in v1.js.

The contract describes the pool account keys of the module hubbahub-accounts-live
(both optional): accounts_machine {account, how: org|reset} (feature
accounts.machine) names the pool account that is this computer's login, and
accounts_meta {name: {email, plan, how, by, at}} (feature accounts.meta) labels
pool accounts; accounts.pool[].email is an optional string. Clients show the
computer login quota as that account's page instead of a separate "computer
login" page, and the account email from the pool first, accounts_meta second.
No rule change in v1.js.

The watch check counts a voice message from the client, sent by the module
hubbahub-voice-own (owner: true, channel mod:hubbahub-voice-own), as the owner's
words; other mod:* channels stay non-owner. No rule change in v1.js.

The contract describes the shots of a question (feature question.shots): the
snapshot key question_shots maps an open card id (qN, as in todo[] and
sessions[].pending[]) to {session, files: [{seq|null, path, url, name,
caption|null, kind image|video|file, ts, via turn|attach}]}; a closed card leaves
the key within ~2 s. Clients show image files as thumbnails under the first
question, before the options, and open them in the gallery. No rule change in
v1.js.

The contract describes device telemetry (module hubbahub-client-metrics, feature
client.metrics): POST /api/client/metrics {client_id, client, version, build,
kind, payload} sends a MetricKit report from the iPhone or Mac app, owner only;
202 {ok, id}, a repeated client_id returns the same id with duplicate: true.
400 and 413 are final for that report; 503 and network failures are retried with
the same client_id. Clients send nothing without the feature. No rule change in
v1.js.

The contract describes the link between a correction and the original message
(edit-message 0.2.0, feature send.correction.replaces): POST /api/send/correction
takes an optional replaces (exact original id mN); the snapshot key
correction_refs maps a correction id to {replaces, session}; GET
/api/correction-ref?message=mN (owner only) returns the same pair for a link the
snapshot left out, 404 when there is none. Clients put the correction's text in
place of the original bubble; without a link it stays a quoted correction.
tools/check.mjs reads one link through the handle when the live snapshot has
any. No rule change in v1.js.

The contract describes the thread of a To-do item (hubbahub-todo-own 0.8.0):
snapshot.todo[].thread and snapshot.todo_done[].thread are optional lists of feed
row numbers (seq) in the item's session: the owner's words from the item's field
and the session's reply. A reply from the field closes only an item of kind
asked; action and review stay open until ticked. No rule change in v1.js.

## 2026-10-20 · 1.1.5 (API 1, rules rev 5)

The contract describes three optional module additions on flagman hubs: send
audit (POST /api/send/audit, answer send_audit, snapshot key send_audit), the
limit pause of sessions (snapshot key sessions_extra, feature session.quota_hold)
and words sent on behalf of an agent (POST /api/send/agent, answer send_agent; its
feed row carries channel and from). Hubs without these modules are unaffected.
The v1.js adapter rules are unchanged.

## 2026-10-20 · 1.1.4 (API 1, rules rev 5)

Messages a schedule job, another session, a module or a plugin sends through the
owner's channels (hub send from a job arrives as cli) no longer appear as the
owner's words in Mac and phone clients. The author now comes from the timeline's
`from` field; hubs without that field keep the channel rule. The watch check
compares owner words the same way.

## 2026-10-15 · 1.1.3 (API 1, rules rev 4)

Codex and other agent replies use readable paragraphs in Mac and phone clients.
Recognized report headers become a visible status, result, evidence and next step;
original text remains in source_text. Existing Markdown, code, owner messages and
unknown report formats stay intact. Update the client-api plugin; apps fetch the
new rules automatically without a new build or hub restart.
