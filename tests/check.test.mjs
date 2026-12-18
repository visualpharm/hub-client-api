// node --test tests/
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkClientMetrics, checkCore, diff, checkCorrectionRef, checkFiles, checkSendAgent, checkSpaceArticle, checkSpaceNotes, checkSpaceQuestion, checkSpaceReferences, checkSendAudit, checkSendCorrection, checkSnapshot, checkSnippets, checkTimeline, loadRules } from "../tools/check.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const contract = JSON.parse(fs.readFileSync(path.join(root, "contract", "v1.json"), "utf8"));
const v1 = loadRules(path.join(root, "v1.js"));
const future = loadRules(path.join(root, "tests", "future-v1.js"));

const snapshot = () => ({
  seq: 7, epoch: "e1", version: "abc", timeline_rev: { hub: 3 },
  sessions: [{ name: "hub", kind: "hub", state: "idle", since: 5, recap: { text: "Готово", ts: 6 },
               pending: [{ request_id: "r1", tool: "AskUserQuestion", input: { questions: [] } }] }],
  messages: { m1: { state: "queued", removable: true } },
  schedule: [{ id: "j1", state: "active", next: 100, prompt: "Проверь почту" }],
  limits: { windows: { five_hour: { used: 0.4, resets: 200 } } },
  extensions: [{ name: "flow", main: "main.js" }], features: ["push"], owner: { lang: "ru" },
  reactions: { taken: {} },   // taken — всегда, даже без модуля «Реакции»
});
const timeline = () => ({
  epoch: "e1", rev: 3, full: true,
  items: [{ k: 1, seq: 1, ts: 1, kind: "in", id: "m1", text: "Привет", attachments: [] },
          { k: 2, seq: 2, ts: 2, kind: "out", text: "Здравствуйте" },
          { k: 3, seq: 3, ts: 3, kind: "later-kind", anything: 1 }],
});

test("нынешний хаб — в виде договора; новые поля и виды строк клиенту не мешают", () => {
  assert.deepEqual(checkSnapshot(contract, v1, { ...snapshot(), brand_new: 1 }), []);
  assert.deepEqual(checkTimeline(contract, v1, timeline()), []);
});

test("хаб переименовал или сменил тип поля — сверка называет, какое", () => {
  const s = snapshot();
  s.fleet = s.sessions.map(({ state, ...x }) => ({ ...x, status: state }));
  delete s.sessions;
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.sessions: нет поля"]);
  const typed = snapshot();
  typed.sessions[0].since = "5";
  typed.messages.m1.removable = "yes";
  assert.deepEqual(checkSnapshot(contract, v1, typed),
                   ["snapshot.sessions[].since: string вместо number", "snapshot.messages.*.removable: string вместо boolean"]);
  const t = timeline();
  t.items[0] = { k: 1, kind: "in", text: "Привет" };
  delete t.rev;
  assert.deepEqual(checkTimeline(contract, v1, t), ["timeline.rev: нет поля (number)", "timeline.items[in].id: нет поля (string)"]);
});

test("правила возвращают изменённый хаб к виду версии 1", () => {
  const s = snapshot();
  s.fleet = s.sessions.map(({ state, ...x }) => ({ ...x, status: state }));
  delete s.sessions;
  const t = timeline();
  t.rows = t.items.map(({ kind, ...x }) => ({ ...x, type: kind }));
  delete t.items;
  assert.deepEqual(checkSnapshot(contract, future, s), []);
  assert.deepEqual(future.snapshot(s).sessions[0].state, "idle");
  assert.deepEqual(checkTimeline(contract, future, t), []);
  assert.deepEqual(future.request({ method: "GET", path: "/api/timeline", query: { session: "hub", since: "0" } }),
                   { method: "GET", path: "/api/lines", query: { since: "0", name: "hub" } });
  // те же правила на прежнем хабе ничего не портят
  assert.deepEqual(future.snapshot(snapshot()).sessions, snapshot().sessions);
});

test("v1: поле correction клиента до хаба не доходит, остальное — как есть", () => {
  const send = { method: "POST", path: "/api/send", query: {}, body: { session: "hub", text: "Два.", correction: true, quote: "Один" } };
  assert.deepEqual(v1.request(send).body, { session: "hub", text: "Два.", quote: "Один" });
  const answer = { method: "POST", path: "/api/answer", query: {}, body: { session: "hub", request_id: "r1", answers: {} } };
  assert.deepEqual(v1.request(answer), answer);
  assert.equal(v1.api, 1);
});

test("v1: card и client_id в /api/send доходят до хаба как есть — ответ на карточку и идемпотентность", () => {
  const send = { method: "POST", path: "/api/send", query: {},
                 body: { session: "hub", text: "Два.", card: "q12", client_id: "c47b8f2a-1_" } };
  assert.deepEqual(v1.request(send), send);
});

test("reactions: taken — всегда; правила подкладывают его хабам до модуля «Реакции»", () => {
  // модуль выключен (features без «reactions»): значков нет, taken остаётся — свёртка отвеченного не модуль (14.10)
  const off = snapshot();
  off.reactions = { taken: { hub: 12 } };
  assert.deepEqual(checkSnapshot(contract, v1, off), []);
  // договор требует: без правил хаб без reactions/taken — расхождение, сверка называет
  const emptied = snapshot();
  emptied.reactions = {};
  assert.deepEqual(checkSnapshot(contract, none, emptied), ["snapshot.reactions.taken: нет поля"]);
  const gone = snapshot();
  delete gone.reactions;
  assert.deepEqual(checkSnapshot(contract, none, gone), ["snapshot.reactions: нет поля"]);
  // хаб до модуля не слал reactions вовсе, ранний — значки без свёртки: правила подкладывают пустую свёртку
  assert.deepEqual(v1.snapshot(gone).reactions, { taken: {} });
  assert.deepEqual(checkSnapshot(contract, v1, gone), []);
  const early = snapshot();
  early.reactions = { badges: { m1: "👍" } };
  assert.deepEqual(checkSnapshot(contract, v1, early), []);
  // свой taken правило не трогает — неверный тип остаётся расхождением
  const typed = snapshot();
  typed.reactions = { taken: { hub: "12" } };
  assert.deepEqual(checkSnapshot(contract, v1, typed), ["snapshot.reactions.taken.*: string вместо number"]);
  // модуль включён: значки ленты (badges, прежние места — ключ-номер события и messages[].reaction) на месте
  const on = snapshot();
  on.features = ["push", "reactions"];
  on.reactions = { "218545": "👍", badges: { m1: "👍" }, taken: { hub: 12 } };
  on.messages = { m1: { state: "queued", removable: true, reaction: "👍" } };
  assert.deepEqual(checkSnapshot(contract, v1, on), []);
  const badgeTyped = snapshot();
  badgeTyped.features = ["reactions"];
  badgeTyped.reactions = { badges: { m1: 7 }, taken: {} };
  assert.deepEqual(checkSnapshot(contract, v1, badgeTyped), ["snapshot.reactions.badges.*: number вместо string"]);
});

// ---- чьё сообщение: tools/watch.mjs и правило timeline ----
import { checkCalls, checkJournal, checkLive, checkReference, fetches, journalEvents, journalMessages, messagesOf, ownerRows, pageCalls } from "../tools/watch.mjs";
import os from "node:os";

const ref = JSON.parse(fs.readFileSync(path.join(root, "tests", "reference", "hub.json"), "utf8"));
const none = { api: 1, rev: 0, snapshot: (x) => x, timeline: (x) => x, request: (x) => x };

test("эталон: словами владельца — только его сообщения; ответы и файлы на месте", () => {
  assert.deepEqual(checkReference(v1, ref, "hub"), []);
  const items = v1.timeline(structuredClone(ref.timeline)).items;
  assert.deepEqual(ownerRows(items).map((it) => it.id), ["m1", "m2", "m3", "m9", "m17"]);
  assert.deepEqual(items.filter((it) => ["m5", "m6", "m7", "m15", "m16"].includes(it.id)).map((it) => it.sender), ["hub", "плагин", "ядро", "watch", "Расписание"]);
  assert.equal(items.find((it) => it.id === "m11").sender, "report-maker");   // названный автор не меняется
  assert.deepEqual(v1.timeline({ epoch: "e", rev: 1 }), { epoch: "e", rev: 1 });
});

test("без правила сверка ловит служебное в роли владельца — на эталоне и на живой ленте", () => {
  const bad = checkReference(none, ref, "hub");
  assert.equal(bad.length, 5);
  assert.match(bad[4], /служебное сообщение m16 показано словами владельца/);
  assert.match(bad[0], /служебное сообщение m5 показано словами владельца/);
  const live = checkLive("hub", ref.timeline, ref.timeline);
  assert.equal(live.length, 5);
  assert.match(live[4], /m16 \(от schedule\) показано словами владельца/);
  assert.match(live[1], /m6 \(канал plugin\) показано словами владельца/);
  assert.deepEqual(checkLive("hub", ref.timeline, v1.timeline(structuredClone(ref.timeline))), []);
  // правило потеряло ответ или слово владельца — тоже расхождение
  const fixed = v1.timeline(structuredClone(ref.timeline));
  const lost = { ...fixed, items: fixed.items.filter((it) => it.k !== 4 && it.id !== "m1") };
  assert.deepEqual(checkLive("hub", ref.timeline, lost).slice(0, 2), ["hub: после правил строк 15 вместо 17", "hub: строк out после правил 1 вместо 2"]);
  assert.match(checkLive("hub", ref.timeline, lost)[2], /слово владельца m1 пропало/);
});

test("поле from: автор не владелец — строка служебная, даже из его канала; без from — как раньше", () => {
  const row = (extra) => ({ k: 1, seq: 1, ts: 1, kind: "in", id: "m1", text: "x", channel: "cli", sender: null, ...extra });
  const one = (extra) => v1.timeline({ epoch: "e", rev: 1, items: [row(extra)] }).items[0];
  assert.equal(one({ from: { kind: "schedule" } }).sender, "Расписание");
  assert.equal(one({ from: { kind: "session", name: "colleague-prs" } }).sender, "colleague-prs");
  assert.equal(one({ channel: "web", from: { kind: "module", name: "agent-send" } }).sender, "mod:agent-send");
  assert.equal(one({ channel: "web", from: { kind: "plugin", name: "teams" } }).sender, "ext:teams");
  assert.equal(one({ from: { kind: "core" } }).sender, "ядро");
  assert.equal(one({ from: { kind: "hub" } }).sender, "hub");
  // владелец, старый хаб без поля, from: null (ядро не знает автора) и незнакомый вид — прежнее правило по каналу
  for (const extra of [{ from: { kind: "owner" } }, {}, { from: null }, { from: { kind: "someday" } }, { channel: "web" }, { channel: "telegram" }]) {
    assert.equal(one(extra).sender, null, JSON.stringify(extra));
  }
  // сверка живой ленты: служебное по from без автора — расхождение; слово владельца с from.kind=owner пропало — тоже
  const raw = { items: [row({ from: { kind: "schedule" } })] };
  assert.match(checkLive("hub", raw, raw)[0], /m1 \(от schedule\) показано словами владельца/);
  assert.deepEqual(checkLive("hub", raw, v1.timeline(structuredClone(raw))), []);
  const own = { items: [row({ from: { kind: "owner" } })] };
  assert.match(checkLive("hub", own, { items: [{ ...own.items[0], sender: "x" }] })[0], /слово владельца m1 пропало/);
});

test("журнал против ленты: слово владельца на месте и его словами, чужое — нет", () => {
  const items = v1.timeline(structuredClone(ref.timeline)).items;
  const journal = [
    { id: "m1", session: "hub", owner: true, channel: "web", text: "Сделай отчёт" },
    { id: "m6", session: "hub", owner: false, channel: "plugin", text: "Новые входящие" },
    { id: "m9", session: "hub", owner: true, channel: "web", text: "Ответ на вопрос: Да", took: ["hub"] },
  ];
  const states = { m1: {}, m6: {}, m9: {}, m12: {} };
  assert.deepEqual(checkJournal(journal, { hub: items }, states), []);
  assert.match(checkJournal(journal, { hub: ref.timeline.items }, states)[0], /m6 \(канал plugin\) — не слова владельца/);
  const gone = items.filter((it) => it.id !== "m9");
  assert.match(checkJournal(journal, { hub: gone }, states)[0], /слова владельца m9 нет в ленте/);
  const foreign = items.map((it) => (it.id === "m1" ? { ...it, sender: "плагин" } : it));
  assert.match(checkJournal(journal, { hub: foreign }, states)[0], /слово владельца m1 показано как чужое/);
  // старше ленты или снято — не расхождение
  assert.deepEqual(checkJournal([{ id: "m0", session: "hub", owner: true, channel: "web" }], { hub: items }, { m0: {} }), []);
  assert.deepEqual(checkJournal([{ id: "m12", session: "hub", owner: true, channel: "web" }], { hub: items }, { m12: { state: "cancelled" } }), []);
  // владелец сам отменил (message.cancel) — снимок отдаёт failed, это не потеря
  const cev = [{ seq: 5, type: "message.received", entity: "hub", data: { to: "hub", owner: true, channel: "web", text: "x" } },
               { seq: 9, type: "message.cancel", entity: "m5", data: { channel: "web", owner: true } }];
  const cm = messagesOf(cev);
  assert.equal(cm[0].cancelled, true);
  assert.deepEqual(checkJournal(cm, { hub: [] }, { m5: { state: "failed" } }), []);
  assert.equal(checkJournal(messagesOf([cev[0]]), { hub: [] }, { m5: { state: "failed" } }).length, 1);
  // остановленному исполнителю слово ушло тому, кто поднял: в его ленте его нет — не расхождение
  assert.deepEqual(checkJournal([{ id: "m9", session: "hub", owner: true, channel: "web", rerouted: true }], { hub: gone }, states), []);
  // пришло после снятия лент (номер больше seq снимка, с которого сверка начала): ленты его ещё не могли показать —
  // не расхождение, сверит следующий прогон; до снимка — по-прежнему расхождение
  const late = [{ id: "m9", session: "hub", owner: true, channel: "mod:hubbahub-screencast", text: "Скринкаст", took: ["hub"] }];
  assert.deepEqual(checkJournal(late, { hub: gone }, states, 8), []);
  assert.match(checkJournal(late, { hub: gone }, states, 9)[0], /слова владельца m9 нет в ленте/);
});

test("вызовы клиентов: хаб не отвечает на запрос договора — расхождение; необязательное на этом хабе — нет", async () => {
  const snap = { sessions: [{ name: "hub", kind: "hub" }], extensions: [] };
  const seen = [];
  const ask = (dead) => async (url) => {
    seen.push(url);
    const p = new URL(url).pathname + new URL(url).search;
    if (dead.some((d) => p.startsWith(d))) return { code: 404, type: "application/json" };
    return { code: 200, type: p.startsWith("/api/stream") ? "text/event-stream" : "application/json" };
  };
  const quiet = await checkCalls("http://127.0.0.1:9", contract, v1, snap, ask([]));
  assert.deepEqual(quiet.filter((p) => p.startsWith("запрос клиента")), []);
  assert.ok(seen.includes("http://127.0.0.1:9/api/timeline?session=hub&since=0&epoch="));
  // холодный первый запрос после перезапуска web (хаб молчит) — не расхождение: один повтор; молчит и тогда — сообщаем
  let cold = new Set();
  const flaky = async (url) => (url.includes("/api/timeline") && !cold.has(url) ? (cold.add(url), { code: 0, type: "aborted" }) : ask([])(url));
  const warmed = await checkCalls("http://127.0.0.1:9", contract, v1, snap, flaky, 0);
  assert.deepEqual(warmed.filter((p) => p.includes("молчанием")), []);
  assert.ok(cold.size > 0);
  // под нагрузкой (load ~250) ответ дольше 8 с: повтор ждёт дольше первого запроса (RETRY_MS)
  const slow = async (url, ms = 8000) => (url.includes("/api/timeline") && ms < 20000 ? { code: 0, type: "aborted" } : ask([])(url));
  assert.deepEqual((await checkCalls("http://127.0.0.1:9", contract, v1, snap, slow, 0)).filter((p) => p.includes("молчанием")), []);
  const dead = async (url) => (url.includes("/api/timeline") ? { code: 0, type: "aborted" } : ask([])(url));
  assert.ok((await checkCalls("http://127.0.0.1:9", contract, v1, snap, dead, 0)).some((p) => p.includes("молчанием")));
  const bad = await checkCalls("http://127.0.0.1:9", contract, v1, snap, ask(["/api/flow", "/api/files"]));
  assert.deepEqual(bad.filter((p) => p.startsWith("запрос клиента")),
                   ["запрос клиента GET /api/flow: хаб отвечает 404", "запрос клиента GET /api/flow/history: хаб отвечает 404"]);
});

test("сниппеты: ответ хаба — в виде договора; без обязательного поля сверка называет его", () => {
  const set = () => ({
    items: [{ id: "summary", title: "Сводка", text: "Сводка коротко", origin: "default", pinned: true, added: null },
            { id: "a1", title: "Идея", text: "Запрос", origin: "auto", pinned: false, added: 5 }],
    auto: { enabled: false, count: 2, last_run: null },
    brand_new: 1,
  });
  assert.deepEqual(checkSnippets(contract, set()), []);
  const bad = set();
  delete bad.items[1].pinned;
  delete bad.items[0].id;
  delete bad.auto.count;
  assert.deepEqual(checkSnippets(contract, bad), ["snippets.items[].id: нет поля (string)", "snippets.items[].pinned: нет поля (boolean)",
                                                  "snippets.auto.count: нет поля (number)"]);
  const none = set();
  delete none.auto;
  assert.deepEqual(checkSnippets(contract, none), ["snippets.auto: нет поля"]);
});

test("сниппеты и настройки: пути запросов — необязательные, привязаны к feature snippets; снимок со строками настроек проходит", () => {
  for (const [method, path] of [["GET", "/api/snippets"], ["POST", "/api/snippets"], ["POST", "/api/settings/set"]]) {
    const r = contract.requests.find((x) => x.method === method && x.path === path);
    assert.ok(r, `${method} ${path} есть в договоре`);
    assert.equal(r.optional, true);
    assert.equal(r.feature, "snippets");
  }
  const s = { ...snapshot(), features: ["push", "snippets"],
              settings: [{ key: "snippets.auto", kind: "bool", value: false, group: "Сниппеты", label: "x" },
                         { key: "snippets.count", kind: "num", value: 2, group: "Сниппеты", min: 0, max: 5 }] };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.settings[1].value = 2;
  delete s.settings[0].key;
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.settings[].key: нет поля (string)"]);
});

test("каталог моделей: tier необязателен (старое ядро без него — в виде договора); число в слое — да, текст — нет", () => {
  const s = snapshot();
  s.sessions[0].model_effective = "opus";
  s.models = [{ id: "haiku", title: "Haiku 5.5", vendor: "anthropic", rank: 3, tier: 2 }, { id: "glm", title: "GLM 5.3", vendor: "zai", rank: 0 },
              { id: "default", title: "Default", vendor: null, rank: 99 }];
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.models[0].tier = "2";
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.models[].tier: string вместо number"]);
  assert.deepEqual(v1.snapshot({ ...snapshot(), models: [{ id: "opus", tier: 6 }] }).models, [{ id: "opus", tier: 6 }]);   // правила поле не трогают
});

test("аккаунты расхода, hints_seen и новые пути: все необязательны; снимок без них и с ними проходит", () => {
  for (const [path, feature] of [["/api/hints/seen", "hints"], ["/api/todo/undone", "todo.undone"], ["/api/todo/dismiss", "todo.dismiss"]]) {
    const r = contract.requests.find((x) => x.method === "POST" && x.path === path);
    assert.ok(r, `${path} есть в договоре`);
    assert.equal(r.optional, true);
    assert.equal(r.feature, feature);
  }
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), []);
  const s = { ...snapshot(), hints_seen: ["a"], accounts: { pool: [{ name: "x" }], on: true, switch_at: 0.95 },
              account: { active: "x", seen: { x: { status: "allowed", provider: "claude", ts: 1, windows: { five_hour: { used: 0.3, unit: "fraction", resets: 5 } } } } } };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.accounts.pool[0] = {};
  s.hints_seen = [1];
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.accounts.pool[].name: нет поля (string)", "snapshot.hints_seen[]: number вместо string"]);
});

test("тред пункта To-do: todo[].thread и todo_done[].thread — список seq, необязателен; нет поля — проходит", () => {
  const s = { ...snapshot(), todo: [{ id: "t:12", kind: "action", session: "hub-dev", title: "Проверь", since: 1 }],
              todo_done: [{ id: "t:7", kind: "asked", session: "hub-dev", title: "Готово", since: 1, done_at: 2 }] };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.todo[0].thread = [655101, 655140];
  s.todo_done[0].thread = [];
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.todo[0].thread = "655101";
  s.todo_done[0].thread = ["655101"];
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.todo[].thread: string вместо array", "snapshot.todo_done[].thread[]: string вместо number"]);
});

test("To-do «в процессе» (feature todo.progress, todo-own 0.16.0): todo[].state, progress_at, progress_note — необязательны; есть и нет — проходит, чужой тип — нет", () => {
  const s = { ...snapshot(), todo: [{ id: "t:31", kind: "action", session: "tile-pin", title: "Order the tiles", since: 1 }] };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  Object.assign(s.todo[0], { state: "progress", progress_at: 1761550000, progress_note: "Waiting for the quote" });
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.todo[0].progress_at = "1761550000";
  s.todo[0].progress_note = 5;
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.todo[].progress_at: string вместо number", "snapshot.todo[].progress_note: number вместо string"]);
});

test("sidebar_hidden, space_bookmarks, quote у строки и их пути: необязательны; есть и нет — проходит", () => {
  for (const [path, feature] of [["/api/sidebar/hidden", "sidebar.hidden"], ["/api/space/bookmarks", "space.bookmarks"],
                                 ["/api/space/bookmarks/remove", "space.bookmarks"], ["/api/space/open", "space.bookmarks"]]) {
    const r = contract.requests.find((x) => x.method === "POST" && x.path === path);
    assert.ok(r, `${path} есть в договоре`);
    assert.equal(r.optional, true);
    assert.equal(r.feature, feature);
  }
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), []);
  const s = { ...snapshot(), sidebar_hidden: ["files"],
              space_bookmarks: [{ id: "b1", title: "Док", url: "https://x.y", icon: "doc", opened_at: 5, opens: 2, added_at: 1 }] };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.sidebar_hidden = [1];
  s.space_bookmarks[0] = { id: "b1", opens: "2" };
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.sidebar_hidden[]: number вместо string",
    "snapshot.space_bookmarks[].url: нет поля (string)", "snapshot.space_bookmarks[].opens: string вместо number"]);
  const t = timeline();
  t.items[0].quote = "цитата";
  assert.deepEqual(checkTimeline(contract, v1, t), []);
  t.items[0].quote = 5;
  assert.deepEqual(checkTimeline(contract, v1, t), ["timeline.items[in].quote: number вместо string"]);
});

test("sessions_extra (модуль hubbahub-quota-hold, признак session.quota_hold): необязателен; есть и нет — проходит", () => {
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), []);
  const s = { ...snapshot(), features: ["session.quota_hold"],
              sessions_extra: { "hub-core": { quota_hold: true, hold_mark: { text: "Лимит провайдера исчерпан: задача ждёт в очереди", since: 10 },
                                              ts: 11, until: null, model_effective: null, model_fallback: null } } };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.sessions_extra["hub-core"].until = 1767225600;
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.sessions_extra["hub-core"] = { quota_hold: "yes", hold_mark: { since: 10 }, until: "soon" };
  assert.deepEqual(checkSnapshot(contract, v1, s).length, 3);
});

test("поле из absent — не дефект ядра без него (notes нет в flagman v1.1.3), остальные поля сверяются", () => {
  const dir = fs.mkdtempSync(path.join(fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "core-")), ""));
  fs.mkdirSync(path.join(dir, "modules", "web"), { recursive: true });
  fs.writeFileSync(path.join(dir, "modules", "web", "server.py"), 'P = ("/api/answer", "session", "request_id")\n');
  const one = { ...contract, requests: contract.requests.filter((r) => r.path === "/api/answer") };
  const out = checkCore(one, v1, dir);
  assert.ok(!out.some((x) => x.includes("notes")), out.join("; "));
  assert.ok(out.some((x) => x.includes("answers")), "обязательное поле answers по-прежнему сверяется");
});

// ---- доставка по журналу: ядро отдало слово другой сессии, ротация журнала, настоящая потеря ----
const ev = (seq, type, entity, data, ts = 1792484000 + seq / 1000) => ({ seq, ts, src: "core", type, entity, data });
const said = (seq, to, extra = {}) => ev(seq, "message.received", null, { to, text: "слово " + seq, channel: "web", owner: true, ...extra });

test("журнал: слово спящему исполнителю ядро отдало тому, кто его поднял — не расхождение", () => {
  const events = [
    said(107245, "worker"),
    ev(107246, "host.done", "lead", { do: "type", message: "m107245", attempt: 1, result: "sent" }),
    ev(107247, "turn.started", "lead", { marker: "m107245" }),
    said(111723, "shopper", { quote: "Открой чат", todo: "t:1" }),
    ev(111724, "host.done", "hub-main", { do: "type", message: "m111723", attempt: 1, result: "sent" }),
    ev(111726, "turn.started", "hub-main", { marker: "m111723" }),
  ];
  const msgs = messagesOf(events);
  assert.deepEqual(msgs.map((m) => [m.id, m.took]), [["m107245", ["lead"]], ["m111723", ["hub-main"]]]);
  // ленты адресатов доходят до этих сообщений, но их там нет — ядро показало слово у другой сессии
  const lines = { "worker": [{ kind: "out", seq: 100000 }], shopper: [{ kind: "out", seq: 100000 }],
                  "lead": [], "hub-main": [] };
  const states = { m107245: { state: "delivered" }, m111723: { state: "delivered" } };
  assert.deepEqual(checkJournal(msgs, lines, states), []);
});

test("журнал: голосовое владельца через модуль hubbahub-voice-own — его слова; другой модуль с owner — нет", () => {
  const voice = said(818418, "hub-core", { channel: "mod:hubbahub-voice-own", voice_id: "v1",
                                           attachments: [{ name: "voice.m4a", mime: "audio/mp4" }] });
  const other = said(818419, "hub-core", { channel: "mod:hubbahub-other" });
  const [m, o] = messagesOf([voice, other]);
  assert.equal(m.owner, true);
  assert.equal(o.owner, false);
  const lines = { "hub-core": [{ kind: "in", id: "m818418", seq: 818418 }, { kind: "in", id: "m818419", seq: 818419 }] };
  const out = checkJournal([m, o], lines, { m818418: { state: "delivered" }, m818419: { state: "delivered" } });
  assert.equal(out.length, 1);
  assert.match(out[0], /m818419 \(канал mod:hubbahub-other\) — не слова владельца/);
  // живая лента: строка канала модуля голоса без автора — слово владельца, не расхождение
  const raw = { items: [{ kind: "in", id: "m818418", seq: 818418, channel: "mod:hubbahub-voice-own", sender: null, text: "x" }] };
  assert.deepEqual(checkLive("hub-core", raw, raw), []);
});

test("журнал: скринкаст владельца через модуль hubbahub-screencast — его сообщение, и без слов (подпись-сводка)", () => {
  // клиент шлёт запись на /api/screencast/send (только владелец), модуль отдаёт её сессии после разбора: owner:true,
  // канал модуля; без слов владельца текст — «Скринкаст: сводка», клиенты показывают её под видео, не его словами
  const cast = said(2161240, "hub-core", { channel: "mod:hubbahub-screencast", text: "Скринкаст: 0:13 · фраз: 1",
                                          attachments: [{ name: "screencast-c88e5a08.mp4", mime: "video/mp4",
                                                          screencast: { id: "b6", state: "ready", summary: "0:13 · фраз: 1" } }] });
  const [m] = messagesOf([cast]);
  assert.equal(m.owner, true);
  const lines = { "hub-core": [{ kind: "in", id: "m2161240", seq: 2161240 }] };
  assert.deepEqual(checkJournal([m], lines, { m2161240: { state: "delivered" } }), []);
  const raw = { items: [{ kind: "in", id: "m2161240", seq: 2161240, channel: "mod:hubbahub-screencast", sender: null,
                          text: "Скринкаст: 0:13 · фраз: 1" }] };
  assert.deepEqual(checkLive("hub-core", raw, raw), []);
});

test("журнал: правка сообщения владельца через модуль edit-message — его слова", () => {
  const fix = said(818420, "hub-core", { channel: "mod:edit-message" });
  const [m] = messagesOf([fix]);
  assert.equal(m.owner, true);
  const lines = { "hub-core": [{ kind: "in", id: "m818420", seq: 818420 }] };
  assert.deepEqual(checkJournal([m], lines, { m818420: { state: "delivered" } }), []);
  const raw = { items: [{ kind: "in", id: "m818420", seq: 818420, channel: "mod:edit-message", sender: null, text: "x" }] };
  assert.deepEqual(checkLive("hub-core", raw, raw), []);
});

test("журнал: настоящая потеря — принято, никому не отдано и нет в ленте; доставлено адресату, а в ленте нет", () => {
  const events = [
    said(700001, "shopper"),                                         // принято и потеряно
    said(700002, "shopper"),                                         // ещё в очереди спящей сессии
    said(700003, "shopper"),                                         // ход его взял, лента его потеряла
    ev(700004, "turn.started", "shopper", { marker: "m700099", also: ["m700003"] }),
    said(700005, "shopper"),                                         // ход взял и лента показывает
    ev(700006, "turn.started", "shopper", { marker: "m700005" }),
  ];
  const lines = { shopper: [{ kind: "out", seq: 690000 }, { kind: "in", id: "m700005", seq: 700005 }] };
  const states = { m700001: { state: "failed" }, m700002: { state: "queued" }, m700003: { state: "delivered" }, m700005: { state: "delivered" } };
  const out = checkJournal(messagesOf(events), lines, states);
  assert.equal(out.length, 2);
  assert.match(out[0], /shopper: слово владельца m700001 принято ядром, но не доставлено \(failed\) и нет в ленте/);
  assert.match(out[1], /shopper: слова владельца m700003 нет в ленте/);
});

test("журнал после ротации: ход с маркером остался только в архиве — доставка находится", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "watch-journal-"));
  fs.mkdirSync(path.join(dir, "journal-archive"));
  const now = 1792490000;
  const line = (e) => JSON.stringify(e) + "\n";
  // архив: всё до ротации; журнал: выборка прежних событий (слово осталось, ход — нет) и новое после ротации
  fs.writeFileSync(path.join(dir, "journal-archive", "journal-1-107300.jsonl"),
    [ev(1, "core.snapshot", null, {}, now - 90000), said(107245, "worker"), ev(107247, "turn.started", "lead", { marker: "m107245" })]
      .map((e) => line({ ...e, ts: e.seq === 1 ? e.ts : now - 7000 + e.seq / 1e6 })).join(""));
  fs.writeFileSync(path.join(dir, "journal.jsonl"),
    [ev(1, "core.snapshot", null, {}, now - 90000), { ...said(107245, "worker"), ts: now - 7000 },
     ev(107301, "core.snapshot", null, { why: "rotate" }, now - 3000), { ...said(107400, "hub"), ts: now - 100 }].map(line).join(""));
  const msgs = journalMessages(path.join(dir, "journal.jsonl"), 3, now);
  assert.deepEqual(msgs.map((m) => [m.id, m.took]), [["m107245", ["lead"]], ["m107400", []]]);
  // мелкие куски чтения: строки на стыке кусков не теряются
  for (const f of [path.join(dir, "journal.jsonl"), path.join(dir, "journal-archive", "journal-1-107300.jsonl")]) {
    assert.deepEqual(journalEvents(f, now - 3 * 3600, 37), journalEvents(f, now - 3 * 3600));
  }
  fs.rmSync(dir, { recursive: true });
});

test("запросы страницы: POST не пробуется GET-ом — путь ищется в коде хаба; без --core не судим", () => {
  const src = `post("/api/x"); fetch("/api/hold", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tab }) }); fetch(\`/api/flow?since=\${last}\`).then(r => r.json()); fetch("/api/usage", { headers: { "X-Hub": "1" } });`;
  assert.deepEqual(fetches(src), [{ url: "/api/hold", method: "POST" }, { url: "/api/flow?since=0", method: "GET" }, { url: "/api/usage", method: "GET" }]);
  assert.deepEqual(pageCalls("страница", src, ['if path == "/api/hold":']), { gets: ["/api/flow?since=0", "/api/usage"], missing: [] });
  assert.deepEqual(pageCalls("страница", src, ["нет его"]).missing, ["страница: запрос POST /api/hold — пути нет в коде хаба"]);
  assert.deepEqual(pageCalls("страница", src).missing, []);
});

test("журнал: до последней ротации живая лента держит лишь выборку — слова адресату оттуда не потеря; после — сверяем", () => {
  // слово до ротации доставлено адресату, журнал ротирован, в живой ленте хвост без него
  const events = [
    said(108937, "hub-main"), ev(108939, "turn.started", "hub-main", { marker: "m108937" }),
    ev(113433, "core.snapshot", null, { why: "rotate" }),
    said(113500, "hub-main"), ev(113502, "turn.started", "hub-main", { marker: "m113500" }),
  ];
  const lines = { "hub-main": [{ kind: "in", id: "m34700", seq: 34700, sender: "ядро" }, { kind: "out", seq: 113620 }] };
  const msgs = messagesOf(events);
  assert.deepEqual(msgs.map((m) => [m.id, m.fed]), [["m108937", false], ["m113500", true]]);
  const out = checkJournal(msgs, lines, { m108937: { state: "delivered" }, m113500: { state: "delivered" } });
  assert.equal(out.length, 1);
  assert.match(out[0], /hub-main: слова владельца m113500 нет в ленте/);
});

test("тред хаба — сессия с kind hub; hub_name и hub_title — только подпись и бывают пустыми (flagman: title из hub.json)", () => {
  assert.deepEqual(checkSnapshot(contract, v1, { ...snapshot(), hub_name: "", hub_title: "Хаб сессий" }), []);
  const lost = snapshot();
  delete lost.sessions[0].kind;
  assert.deepEqual(checkSnapshot(contract, v1, { ...lost, hub_name: "hub" }), ["snapshot.sessions: нет сессии с kind hub (тред хаба)"]);
  const typed = { ...snapshot(), hub_name: 5 };
  assert.deepEqual(checkSnapshot(contract, v1, typed), ["snapshot.hub_name: number вместо string"]);
});

test("сверка отправок: запрос — необязательный, по feature send.audit, только владелец; ответ и ключ снимка — в виде договора", () => {
  const r = contract.requests.find((x) => x.method === "POST" && x.path === "/api/send/audit");
  assert.ok(r, "POST /api/send/audit есть в договоре");
  assert.equal(r.optional, true);
  assert.equal(r.feature, "send.audit");
  assert.equal(r.owner, true);
  assert.deepEqual(r.body, ["client", "sent", "unconfirmed"]);
  const answer = () => ({ ok: true, confirmed: ["A1B2C3D4"], seq: { A1B2C3D4: 101 }, missing: ["E5F6A7B8"],
                          rejected: [{ client_id: "C9D0E1F2", seq: 12, reason: "сессия закрыта" }], pending: [], too_old: [] });
  assert.deepEqual(checkSendAudit(contract, answer()), []);
  const bad = answer();
  delete bad.missing;
  delete bad.rejected[0].client_id;
  assert.deepEqual(checkSendAudit(contract, bad), ["send_audit.missing: нет поля", "send_audit.rejected[].client_id: нет поля (string)"]);
  const s = { ...snapshot(), features: ["push", "send.audit"],
              send_audit: { since: 1, checked: 3, missing_total: 1, missing_open: 1, rejected_total: 0, late_total: 0,
                            last_missing: [{ client_id: "E5F6A7B8", ts: 2, client: "ios 1.80", to: "hub" }],
                            clients_without_id: { web: 3 }, clients_with_id: { web: 131 }, window: 86400 } };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  delete s.send_audit.last_missing[0].client_id;
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.send_audit.last_missing[].client_id: нет поля (string)"]);
});

test("телеметрия устройства: запрос — необязательный, по feature client.metrics, только владелец; ответ {ok, id} и duplicate", () => {
  const r = contract.requests.find((x) => x.method === "POST" && x.path === "/api/client/metrics");
  assert.ok(r, "POST /api/client/metrics есть в договоре");
  assert.equal(r.optional, true);
  assert.equal(r.feature, "client.metrics");
  assert.equal(r.owner, true);
  assert.deepEqual(r.body, ["client_id", "client", "version", "build", "kind", "payload"]);
  const id = "2026-10-22/ios-1.85-1/ios-metric-3f2a";
  assert.deepEqual(checkClientMetrics(contract, { ok: true, id }), []);
  assert.deepEqual(checkClientMetrics(contract, { ok: true, id, duplicate: true }), []);
  assert.deepEqual(checkClientMetrics(contract, { ok: true }), ["client_metrics.id: нет поля (string)"]);
  const body = { client_id: "ios-metric-3f2a", client: "ios", version: "1.85", build: "1", kind: "metric", payload: { metaData: {} } };
  assert.deepEqual(v1.request({ method: "POST", path: "/api/client/metrics", query: {}, body }).body, body, "тело идёт хабу как есть");
});

test("слова от имени агента: запрос — необязательный, по feature send.agent; ответ в виде договора; строка модуля в ленте не слова владельца", () => {
  const r = contract.requests.find((x) => x.method === "POST" && x.path === "/api/send/agent");
  assert.ok(r, "POST /api/send/agent есть в договоре");
  assert.equal(r.optional, true);
  assert.equal(r.feature, "send.agent");
  assert.deepEqual(r.body, ["agent", "to", "text", "client_id"]);
  assert.deepEqual(checkSendAgent(contract, { ok: true, seq: 10, id: "m10" }), []);
  assert.deepEqual(checkSendAgent(contract, { ok: true, queued: true }), []);
  assert.deepEqual(checkSendAgent(contract, { ok: true, seq: 10, id: "m10", duplicate: true }), []);
  assert.deepEqual(checkSendAgent(contract, { seq: 10 }), ["send_agent.ok: нет поля (boolean)"]);
  assert.deepEqual(checkSendAgent(contract, { ok: true, duplicate: "yes" }), ["send_agent.duplicate: string вместо boolean"]);
  // строка ленты, как её отдаёт ядро flagman (views): sender mod:…, from.kind module, текст «[агент X] …»
  const t = timeline();
  t.items.push({ k: 9, kind: "in", seq: 9, id: "m9", ts: 1, channel: "plugin", sender: "mod:hubbahub-agent-send",
                 from: { kind: "module", name: "hubbahub-agent-send" }, text: "[агент codex] Выполнено" });
  assert.deepEqual(checkTimeline(contract, v1, t), []);
  const out = v1.timeline(t).items.at(-1);
  assert.equal(out.sender, "mod:hubbahub-agent-send");   // правила автора не меняют: клиент отличает его от слов владельца
  assert.equal(out.from.kind, "module");
  t.items.at(-1).from = "codex";
  assert.deepEqual(checkTimeline(contract, v1, t), ["timeline.items[in].from: string вместо object"]);
});

test("поправка к отправленному: запрос — необязательный, по feature send.correction, только владелец; ответ в виде договора", () => {
  const r = contract.requests.find((x) => x.method === "POST" && x.path === "/api/send/correction");
  assert.ok(r, "POST /api/send/correction есть в договоре");
  assert.equal(r.optional, true);
  assert.equal(r.feature, "send.correction");
  assert.equal(r.owner, true);
  assert.deepEqual(r.body, ["session", "text", "quote", "client_id", "replaces"]);
  assert.ok(r.absent && r.absent.replaces, "replaces — поле edit-message 0.2.0: у прежних выпусков его нет");
  assert.deepEqual(v1.request({ method: "POST", path: r.path, query: {}, body: { session: "a", text: "b", quote: "c", replaces: "m3" } }).body,
                   { session: "a", text: "b", quote: "c", replaces: "m3" }, "правила тело поправки не трогают");
  assert.deepEqual(checkSendCorrection(contract, { ok: true, seq: 10 }), []);
  assert.deepEqual(checkSendCorrection(contract, { ok: true, queued: true }), []);
  assert.deepEqual(checkSendCorrection(contract, { seq: 10 }), ["send_correction.ok: нет поля (boolean)"]);
  assert.deepEqual(checkSendCorrection(contract, { ok: true, seq: "10" }), ["send_correction.seq: string вместо number"]);
});

test("связь поправки с исходным (edit-message 0.2.0, feature send.correction.replaces): ключ снимка, ручка и её ответ; без обязательного поля сверка называет его", () => {
  assert.ok(contract.snapshot.correction_refs, "snapshot.correction_refs есть в договоре");
  const s = { ...snapshot(), features: ["push", "send.correction", "send.correction.replaces"],
              correction_refs: { m7: { replaces: "m3", session: "example" }, m9: { replaces: "m3", session: "example" } } };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  assert.deepEqual(checkSnapshot(contract, v1, { ...s, correction_refs: {} }), [], "связей нет (или не доказаны) — пустой объект");
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), [], "хаб без модуля 0.2.0 — ключа нет вовсе");
  assert.equal(v1.snapshot(s).correction_refs.m7.replaces, "m3", "правила связь не трогают");
  delete s.correction_refs.m7.replaces;
  delete s.correction_refs.m9.session;
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.correction_refs.*.replaces: нет поля (string)",
                                                    "snapshot.correction_refs.*.session: нет поля (string)"]);
  s.correction_refs = { m7: { replaces: 3, session: "example" } };
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.correction_refs.*.replaces: number вместо string"]);
  s.correction_refs = [{ replaces: "m3", session: "example" }];
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.correction_refs: array вместо object"]);

  const r = contract.requests.find((x) => x.method === "GET" && x.path === "/api/correction-ref");
  assert.ok(r, "GET /api/correction-ref есть в договоре");
  assert.equal(r.optional, true);
  assert.equal(r.feature, "send.correction.replaces");
  assert.equal(r.owner, true);
  assert.deepEqual(r.query, ["message"]);
  assert.equal(r.probe, undefined, "живой пробы вслепую нет: на выдуманный id ручка честно отвечает 404");
  assert.deepEqual(checkCorrectionRef(contract, { replaces: "m3", session: "example" }), []);
  assert.deepEqual(checkCorrectionRef(contract, { replaces: "m3" }), ["correction_ref.session: нет поля (string)"]);
  assert.deepEqual(checkCorrectionRef(contract, { session: "example" }), ["correction_ref.replaces: нет поля (string)"]);
  assert.deepEqual(checkCorrectionRef(contract, { replaces: "m3", session: 1 }), ["correction_ref.session: number вместо string"]);
});

test("кадры вопроса (feature question.shots): ключ снимка question_shots необязателен, у открытой карточки — session и файлы с path и url", () => {
  assert.ok(contract.snapshot.question_shots, "snapshot.question_shots есть в договоре");
  const file = { seq: 7, path: "/tmp/a.png", url: "/api/file?path=%2Ftmp%2Fa.png", name: "a.png", caption: null, kind: "image", ts: 5, via: "turn" };
  const s = { ...snapshot(), features: ["push", "question.shots"], question_shots: { q1: { session: "hub", files: [file, { ...file, seq: null, kind: "video", via: "attach" }] } } };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  assert.deepEqual(checkSnapshot(contract, v1, { ...s, question_shots: {} }), [], "открытых карточек с кадрами нет — пустой объект");
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), [], "хаб без модуля — ключа нет вовсе");
  assert.equal(v1.snapshot(s).question_shots.q1.files.length, 2, "правила кадры не трогают");
  s.question_shots.q1.files[0] = { ...file, path: undefined };
  s.question_shots.q1.files[1] = { ...file, url: 3 };
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.question_shots.*.files[].path: нет поля (string)",
                                                    "snapshot.question_shots.*.files[].url: number вместо string"]);
  s.question_shots = { q1: { files: [] } };
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.question_shots.*.session: нет поля (string)"]);
});

test("аккаунты пула (модуль hubbahub-accounts-live): accounts_machine и accounts_meta необязательны, почта в пуле — строка", () => {
  assert.ok(contract.snapshot.accounts_machine, "snapshot.accounts_machine есть в договоре");
  assert.ok(contract.snapshot.accounts_meta, "snapshot.accounts_meta есть в договоре");
  const s = { ...snapshot(), features: ["push", "accounts.machine", "accounts.meta"],
    accounts: { pool: [{ name: "work-claude", email: "me@example.com" }, { name: "spare" }], on: false },
    accounts_machine: { account: "work-claude", how: "org" },
    accounts_meta: { "work-claude": { email: "me@example.com", plan: "max", how: "machine" }, spare: { email: "team@example.com", how: "manual", by: "hub", at: 1792500000 } } };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), [], "хаб без модуля — ключей нет вовсе");
  assert.deepEqual(checkSnapshot(contract, v1, { ...s, accounts_machine: { how: "reset" } }), ["snapshot.accounts_machine.account: нет поля (string)"]);
  assert.deepEqual(checkSnapshot(contract, v1, { ...s, accounts_meta: { spare: { email: 3 } } }), ["snapshot.accounts_meta.*.email: number вместо string"]);
  assert.deepEqual(checkSnapshot(contract, v1, { ...s, accounts: { pool: [{ name: "a", email: 1 }] } }), ["snapshot.accounts.pool[].email: number вместо string"]);
});

test("закрытые карточки sessions[].answered: необязательны (старое ядро и мок без них); у записи — request_id, seq, sig", () => {
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), []);
  const s = snapshot();
  s.sessions[0].answered = [{ request_id: "r0", seq: 12, sig: "6d2087c8fdb0" },
                            { request_id: "r9", seq: 14, sig: "62d01b082e3e", client_id: "C9D0E1F2" }];
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  const bad = snapshot();
  bad.sessions[0].answered = [{ seq: "12", sig: "x" }];
  assert.deepEqual(checkSnapshot(contract, v1, bad),
                   ["snapshot.sessions[].answered[].request_id: нет поля (string)", "snapshot.sessions[].answered[].seq: string вместо number"]);
  const wrong = snapshot();
  wrong.sessions[0].answered = ["r0"];
  assert.notDeepEqual(checkSnapshot(contract, v1, wrong), []);
});

test("счёт Inbox inbox_waiting (модуль hubbahub-inbox-count): необязателен — ядро без модуля и мок без него; в объекте count — число", () => {
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), []);
  for (const count of [0, 3]) assert.deepEqual(checkSnapshot(contract, v1, { ...snapshot(), inbox_waiting: { count } }), []);
  assert.deepEqual(checkSnapshot(contract, v1, { ...snapshot(), inbox_waiting: {} }), ["snapshot.inbox_waiting.count: нет поля"]);
  assert.deepEqual(checkSnapshot(contract, v1, { ...snapshot(), inbox_waiting: { count: "0" } }), ["snapshot.inbox_waiting.count: string вместо number"]);
  assert.notDeepEqual(checkSnapshot(contract, v1, { ...snapshot(), inbox_waiting: 0 }), []);
});

test("space_pages и GET /api/space/page: необязательны, привязаны к feature space.pages; есть и нет — проходит", () => {
  const r = contract.requests.find((x) => x.method === "GET" && x.path === "/api/space/page");
  assert.ok(r, "путь есть в договоре");
  assert.equal(r.optional, true);
  assert.equal(r.feature, "space.pages");
  assert.deepEqual(r.query, ["id"]);
  assert.deepEqual(checkSnapshot(contract, v1, snapshot()), []);
  const s = { ...snapshot(), space_pages: [{ id: "p1", name: "stages", title: "Этапы работ", kind: "html", size: 27756, added_at: 1793447361.5, updated_at: 1793448673.7, rev: 2 }] };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.space_pages[0] = { title: "x", rev: "2" };
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.space_pages[].id: нет поля (string)", "snapshot.space_pages[].rev: string вместо number"]);
});

test("POST /api/send: app и app_version в теле (feature send.app); ядро без признака поля не читает — клиент шлёт всегда", () => {
  const r = contract.requests.find((x) => x.method === "POST" && x.path === "/api/send");
  assert.ok(r.body.includes("app") && r.body.includes("app_version"));
  assert.ok(r.absent.app && r.absent.app_version);
  assert.match(contract.about, /send\.app/);
});

test("файлы: ответ GET /api/files; screenshot — снимок экрана (files.screenshots), у прежнего модуля поля нет", () => {
  const row = (extra) => ({ path: "/x/a.png", name: "a.png", image: true, by: "example", session: "example", ts: 1, seq: 2,
                            voice: false, ...extra });
  assert.deepEqual(checkFiles(contract, { items: [row({ screenshot: true }), row({ screenshot: false })], more: false, building: false }), []);
  assert.deepEqual(checkFiles(contract, { items: [row()], more: true, building: true }), [], "прежний модуль: без screenshot");
  assert.deepEqual(checkFiles(contract, { items: [row({ screenshot: "yes" })], more: false }), ["files.items[].screenshot: string вместо boolean"]);
  const bad = row();
  delete bad.by;
  assert.deepEqual(checkFiles(contract, { items: [bad] }), ["files.items[].by: нет поля (string)", "files.more: нет поля (boolean)"]);
  assert.match(contract.answers.about, /files\.screenshots/, "в договоре сказано, по какому признаку клиент делит Медиа");
});

test("Space 0.16.0: space_references/space_notes в снимке, ответы notes/article/question, ref в /api/send", () => {
  const ref = { id: "m1", session: "a", ts: 1, title: "t", question: "q", question_seq: 1, link: "#/s/a?seq=2",
                answer: { seq: 2, ts: 2, text: "x" }, opened: false, keep: false, archived: false, auto: null, why: "", note: null,
                what: "", proj: "", until: null, thread: [3], cards: ["q9"] };
  const s = { ...snapshot(), space_references: [{ ...ref }], space_references_unread: 1, space_notes: [{ kind: "ref", ...ref, rank: 0 },
    { kind: "note", id: "n1", session: "a", title: "t", body: "b", links: [], ts: 1, items: [{ id: "m1", title: "t", ts: 1 }], opened: false, keep: false, thread: [], cards: [] }] };
  assert.deepEqual(checkSnapshot(contract, v1, s), []);
  s.space_references[0].thread = ["3"];
  s.space_references_unread = "1";
  assert.deepEqual(checkSnapshot(contract, v1, s), ["snapshot.space_references[].thread[]: string вместо number", "snapshot.space_references_unread: string вместо number"]);
  assert.deepEqual(checkSpaceReferences(contract, { references: [ref], next: null, unread: 1 }), []);
  assert.deepEqual(checkSpaceNotes(contract, { notes: [], unread: 0 }), []);
  assert.deepEqual(checkSpaceNotes(contract, { unread: 0 }), ["space_notes.notes: нет поля"]);
  const art = { id: "m1", title: "t", question: "q", answer: "a", attachments: [{ path: "/x", name: "x", kind: "image" }], session: "a",
                answer_seq: 2, answer_ts: 2, question_seq: 1, ts: 1, opened: false, keep: false, archived: false, link: "#", thread: [], cards: ["q9"] };
  assert.deepEqual(checkSpaceArticle(contract, art), []);
  const card = { id: "q9", session: "a", request_id: "r", ts: 1, state: "answered", how: "button", why: null, closed_ts: 2,
                 questions: [{ question: "?", header: "h", multi: false, options: [{ label: "A", description: "d" }] }],
                 answer: [{ question: "?", choice: ["A"], comment: "", text: "A" }] };
  assert.deepEqual(checkSpaceQuestion(contract, card), []);
  assert.deepEqual(checkSpaceQuestion(contract, { ...card, state: undefined }), ["space_question.state: нет поля (string)"]);
  const send = contract.requests.find((r) => r.method === "POST" && r.path === "/api/send");
  assert.ok(send.body.includes("ref") && send.absent.ref);
  for (const [path, feature] of [["/api/space/notes", "space.notes"], ["/api/space/references/article", "space.references"], ["/api/space/question", "space.references.cards"]])
    assert.equal(contract.requests.find((r) => r.path === path).feature, feature);
});

test("inbox_protocol: takeover и срок удержания описаны, примеры сходятся с токеном", () => {
  const ip = contract.inbox_protocol;
  assert.ok(ip, "раздел inbox_protocol есть");
  for (const k of ["draft_control", "draft_state", "draft_control_failed"]) assert.ok(ip.events[k], k);
  const { takeover, takeover_ok, takeover_failed, expired } = ip.examples;
  assert.equal(takeover.action, "takeover");
  assert.equal(takeover_ok.rid, takeover.rid);
  assert.equal(takeover_ok.inbox.holder, takeover.editor);
  assert.equal(takeover_ok.inbox.edit_version, takeover.inbox.edit_version + 1);
  assert.equal(takeover_failed.rid, takeover.rid);
  assert.equal(expired.reason, "expired");
  assert.equal(expired.rid, `expired:${expired.inbox.edit_version}:${expired.id}`);
  assert.equal(expired.inbox.held, false);
  assert.equal(expired.inbox.holder, null);
  for (const k of ["v", "version", "edit_version", "held"]) assert.ok(k in takeover.inbox && k in takeover_ok.inbox, k);
  assert.deepEqual(ip.events.draft_control["inbox!"], ip.token);
  assert.deepEqual(ip.events.draft_state["inbox!"], ip.token);
  assert.ok("takeover" in ip.config.inbox_protocol && "inbox_hold_ttl" in ip.config);
  assert.equal(takeover_ok.inbox.held, true);
  assert.equal(typeof takeover_failed.error, "string");
});

test("пути, которые зовут клиенты main: каждый в договоре, у ответа есть форма, примеры модулей сходятся", () => {
  const calls = [
    ["POST", "/api/away"], ["POST", "/api/owner/back"], ["POST", "/api/interrupt"], ["POST", "/api/session/compact"],
    ["POST", "/api/session/reload"], ["POST", "/api/session/remove"], ["POST", "/api/question/dismiss"], ["POST", "/api/tools"],
    ["POST", "/api/accounts/use"], ["POST", "/api/session/rename"], ["POST", "/api/session/wake"], ["POST", "/api/client/theme"],
    ["POST", "/api/presence/location"], ["POST", "/api/quick-route"], ["POST", "/api/screencast/send"], ["GET", "/api/screencast/status"],
    ["POST", "/api/telemetry/input"], ["POST", "/api/todo/done"], ["GET", "/api/usage/cycles"], ["POST", "/api/ask"], ["GET", "/api/ask"],
    ["GET", "/api/ask/source"], ["GET", "/api/send/receipt"], ["POST", "/api/voice/save"], ["GET", "/api/voice/status"],
    ["POST", "/api/upload/forget"], ["POST", "/api/refresh"], ["POST", "/api/mod/hubbahub-auto-away/active"],
    ["GET", "/api/mod/hubbahub-podcast/chapters"], ["POST", "/api/mod/hubbahub-todo-own/later"], ["GET", "/api/mod/hubbahub-todo-own/later"],
  ];
  for (const [method, p] of calls) {
    const r = contract.requests.find((x) => x.method === method && x.path === p);
    assert.ok(r, `${method} ${p} в договоре`);
    assert.ok(contract.answers[r.answer], `${method} ${p}: ответ ${r.answer} описан`);
    assert.ok(!r.feature || r.optional, `${method} ${p}: путь за признаком — необязательный`);
    if (method === "GET") assert.equal(r.probe, undefined, `${method} ${p}: без пробы — 503 при запуске или занятом журнале дал бы ложную тревогу сторожа`);
  }
  const ok = (name, value) => assert.deepEqual(diff(value, contract.answers[name], name), [], name);
  ok("send_receipt", { receipt: "accepted", seq: 12, id: "m12" });
  ok("send_receipt", { receipt: "refused", error: "Сессии X нет.", code: "no_session" });
  ok("voice_save", { id: "v1", state: "pending", send: "pending", duplicate: true });
  ok("voice_status", { id: "v1", state: "ok", text: "привет", model: "mai", engines: ["mai"], send: { state: "sent", seq: 40, client_id: "c1", session: "hub" } });
  ok("upload_forget", { ok: true, removed: false });
  ok("refresh", { ok: true, gen: 3 });
  ok("auto_away_active", { ok: true, minutes: 10, auto: false });
  ok("podcast_chapters", { file: "/a/podcast-1/podcast.m4a", duration_s: 50.2, chapters: [{ start_s: 0, end_s: 50.2, title: "Главное" }] });
  ok("todo_later", { ok: true, id: "t:1", later: null, text: null });
  ok("todo_later_list", { later: [{ id: "t:1", later: 1800000000, later_text: "ср 28.10, 10:00" }], rev: "r1" });
  assert.deepEqual(diff({ ok: true }, contract.answers.auto_away_active, "auto_away_active"), ["auto_away_active.auto: нет поля"]);
  assert.deepEqual(diff({ state: "ok" }, contract.answers.voice_status, "voice_status"), ["voice_status.id: нет поля"]);
});
