import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { strict as assert } from 'node:assert';

import { setLanguage } from '../src/i18n/locale.js';
import { pruneSettingsDb, pruneSettingsJson } from '../src/storage/settings.js';

const target = "01234567-89ab-cdef-0123-456789abcdef";
const other = target + "0";
const ids = new Set([target]);
const owner = "electron-owner-atoms:test";

test("storage diagnostics honor the selected language", () => {
  const expected = {
    ko: /앱 설정/, en: /app settings/, ja: /アプリの設定/, zh: /应用设置/, "zh-Hant": /App 設定/,
  };
  try {
    for (const locale of ["ko", "en", "ja", "zh", "zh-Hant"] as const) {
      setLanguage(locale);
      assert.throws(() => pruneSettingsJson("{", ids), expected[locale]);
    }
  } finally {
    setLanguage("ko");
  }
});

test("legacy JSON prunes selected references without changing projects or remote state", () => {
  const legacy = {
    "pinned-thread-ids": [other, target, target],
    "projectless-thread-ids": [target],
    "thread-project-membership-host-ids": { [target]: "local", [other]: "remote" },
    "thread-project-assignments": { [target]: {}, [other]: {} },
    "sidebar-project-thread-orders": { [target]: [target, other], second: [other] },
    "thread-titles": { titles: { [target]: "x", [other]: target }, order: [other, target] },
    "pinned-project-ids": [target],
    "project-order": [target],
    "electron-persisted-atom-state": {
      "app-server-pinned-thread-order-v1": [target, other],
      "prompt-history": [target],
    },
    [owner]: {
      "unified-sidebar-pinned-order-v1": [
        "local:" + target, "remote:" + target,
        { hostId: "local", threadId: target }, { hostId: "other", threadId: target },
      ],
      "desktop-last-route-v1": "/remote/" + target,
      "thread-user-activity-times-v1": {
        [JSON.stringify(["local", target])]: 12, [JSON.stringify(["remote", target])]: 34,
      },
      "chatgpt-sidebar-state-v2": { pinnedConversations: [target] },
    },
  };
  const cleaned = pruneSettingsJson(JSON.stringify(legacy), new Set([target, other]));
  assert.deepEqual(JSON.parse(cleaned), {
    ...legacy,
    "pinned-thread-ids": [other],
    "projectless-thread-ids": [],
    "thread-project-membership-host-ids": { [other]: "remote" },
    "thread-project-assignments": { [other]: {} },
    "sidebar-project-thread-orders": { [target]: [other], second: [other] },
    "thread-titles": { titles: { [other]: target }, order: [other] },
    "electron-persisted-atom-state": {
      "app-server-pinned-thread-order-v1": [other], "prompt-history": [target],
    },
    [owner]: {
      ...legacy[owner],
      "unified-sidebar-pinned-order-v1": ["remote:" + target, { hostId: "other", threadId: target }],
      "thread-user-activity-times-v1": { [JSON.stringify(["remote", target])]: 34 },
    },
  });
  const formatted = JSON.stringify(JSON.parse(cleaned), null, 2) + "\n";
  assert.equal(pruneSettingsJson(formatted, ids), formatted);
});

test("settings SQL preview, apply and verification use exact scope and thread matches", t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE settings (scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
    PRIMARY KEY (scope, key)) WITHOUT ROWID`);
  const insert = db.prepare("INSERT INTO settings VALUES (?, ?, ?)");
  insert.run("global", "pinned-thread-ids", JSON.stringify([target, other]));
  insert.run("global", "pinned-project-ids", JSON.stringify([target]));
  insert.run("global", "thread-project-membership-host-ids", JSON.stringify({ [target]: "local" }));
  insert.run(owner, "desktop-last-route-v1", JSON.stringify("/local/" + target));
  insert.run("atom", "thread-descriptions-v1", JSON.stringify({ [target]: other, [other]: target }));
  insert.run(owner, "app-server-pinned-thread-order-v1", JSON.stringify([target]));
  insert.run("remote", "pinned-thread-ids", JSON.stringify([target]));
  insert.run(owner, "unused", "unrelated non-JSON");

  // 검증용 변경 전후 상태 수집
  const snapshot = () => db.prepare("SELECT * FROM settings ORDER BY scope,key").all();
  const before = snapshot();
  assert.equal(pruneSettingsDb(db, ids, false), 5);
  assert.deepEqual(snapshot(), before);
  db.exec("BEGIN");
  assert.equal(pruneSettingsDb(db, ids, true), 5);
  assert.equal(pruneSettingsDb(db, ids, false), 0);
  assert.deepEqual(snapshot().map(row => [row.scope, row.key, row.value]), [
    ["atom", "thread-descriptions-v1", JSON.stringify({ [other]: target })],
    [owner, "app-server-pinned-thread-order-v1", "[]"],
    [owner, "unused", "unrelated non-JSON"],
    ["global", "pinned-project-ids", JSON.stringify([target])],
    ["global", "pinned-thread-ids", JSON.stringify([other])],
    ["global", "thread-project-membership-host-ids", "{}"],
    ["remote", "pinned-thread-ids", JSON.stringify([target])],
  ]);
  db.exec("ROLLBACK");
  assert.deepEqual(snapshot(), before);
});

test("unsupported data and duplicate keys do not silently overwrite user settings", t => {
  assert.throws(() => pruneSettingsJson("[]", ids));
  assert.throws(() => pruneSettingsJson(
    `{"unrelated":9007199254740993,"pinned-thread-ids":["${target}"]}`, ids));
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("CREATE TABLE settings (key TEXT, value TEXT)");
  assert.throws(() => pruneSettingsDb(db, ids, true));
  db.exec("ALTER TABLE settings ADD COLUMN scope TEXT");
  const insert = db.prepare("INSERT INTO settings VALUES ('pinned-thread-ids', ?, 'global')");
  insert.run(JSON.stringify([target]));
  assert.equal(pruneSettingsDb(db, ids, false), 1);
  insert.run(JSON.stringify([other]));
  assert.throws(() => pruneSettingsDb(db, ids, true));
  assert.equal(db.prepare("SELECT count(*) n FROM settings").get()?.n, 2);
});
