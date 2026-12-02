import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const TOPICS = new Set(["delivery", "pricing", "other"]);
const MODEL_TIMEOUT_MS = 300;
const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

export async function triageText(text) {
  const modelPromise = classify(text);
  modelPromise.catch(() => {});
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("model timeout")), MODEL_TIMEOUT_MS);
    });
    const raw = await Promise.race([modelPromise, timeout]);
    clearTimeout(timer);
    const result = JSON.parse(raw);
    if (!result || typeof result !== "object" || !TOPICS.has(result.topic)) {
      throw new Error("invalid topic");
    }
    if (typeof result.draft !== "string" || !result.draft.trim()) {
      throw new Error("invalid draft");
    }
    return { status: "ready", topic: result.topic, draft: result.draft };
  } catch (error) {
    clearTimeout(timer);
    console.error(`triage failed: ${error.message}`);
    return { ...MANUAL_REVIEW };
  }
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function handleTriage(request, response) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch {
    return json(response, 400, { status: "invalid_input" });
  }
  if (
    !body || typeof body !== "object" || Array.isArray(body) ||
    typeof body.text !== "string" || !body.text.trim()
  ) {
    return json(response, 400, { status: "invalid_input" });
  }
  return json(response, 200, await triageText(body.text));
}

export function createApp() {
  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      await handleTriage(request, response);
    } catch {
      json(response, 500, { status: "server_error" });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(Number(process.env.PORT || 3000), "127.0.0.1");
}
