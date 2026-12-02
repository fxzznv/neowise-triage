import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./server.mjs";

let server;
let baseUrl;

before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function postTriage(payload, { raw } = {}) {
  const response = await fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ?? JSON.stringify(payload),
  });
  return { status: response.status, body: await response.json() };
}

test("обычный текст возвращает ready с темой и черновиком", async () => {
  const { status, body } = await postTriage({ text: "Здравствуйте, когда будет доставка?" });
  assert.equal(status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
  assert.equal(typeof body.draft, "string");
  assert.ok(body.draft.trim());
});

test("темы pricing и other распознаются", async () => {
  const pricing = await postTriage({ text: "Какая стоимость подписки?" });
  assert.equal(pricing.body.topic, "pricing");
  const other = await postTriage({ text: "Нужна консультация по договору" });
  assert.equal(other.body.topic, "other");
});

test("[timeout] даёт manual_review быстрее 700 мс", async () => {
  const started = performance.now();
  const { status, body } = await postTriage({ text: "проверьте [timeout] пожалуйста" });
  const elapsed = performance.now() - started;
  assert.equal(status, 200);
  assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
  assert.ok(elapsed < 700, `ответ занял ${elapsed.toFixed(0)} мс`);
});

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`сценарий ${marker} даёт manual_review`, async () => {
    const { status, body } = await postTriage({ text: `тест ${marker}` });
    assert.equal(status, 200);
    assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
  });
}

for (const [name, payload, raw] of [
  ["пустая строка", { text: "" }],
  ["строка из пробелов", { text: "   " }],
  ["нестроковый text", { text: 42 }],
  ["отсутствует text", {}],
  ["тело null", null],
  ["тело-массив", [1, 2]],
  ["битый JSON", undefined, "{not json"],
]) {
  test(`invalid_input: ${name}`, async () => {
    const { status, body } = await postTriage(payload, { raw });
    assert.equal(status, 400);
    assert.deepEqual(body, { status: "invalid_input" });
  });
}
