import test from "node:test";
import assert from "node:assert/strict";
import { definitionRequest } from "../app/lib/qc-definition-request.mjs";

test("QC client retains keys after response loss and isolates users; success permits a new intentional request", async () => {
  const stored = new Map();
  const storage = { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) };
  const ids = [];
  const body = { action: "create-template", name: "TEST" };
  const lost = async (_url, request) => { ids.push(JSON.parse(request.body).requestId); throw new Error("response lost"); };
  const success = async (_url, request) => { ids.push(JSON.parse(request.body).requestId); return Response.json({ entityId: "TEST" }); };
  await assert.rejects(definitionRequest(body, "TEST-USER-A", lost, storage));
  await definitionRequest(body, "TEST-USER-B", success, storage);
  assert.notEqual(ids[0], ids[1]);
  await definitionRequest(body, "TEST-USER-A", success, storage);
  assert.equal(ids[0], ids[2]);
  await definitionRequest(body, "TEST-USER-A", success, storage);
  assert.notEqual(ids[2], ids[3]);
  assert.equal(stored.size, 0);
});

test("QC client retains the request key when an HTTP success body is truncated", async () => {
  const ids = [];
  const body = { action: "add-template-item", criterion: "TEST" };
  await assert.rejects(definitionRequest(body, "TEST-TRUNCATED", async (_url, request) => {
    ids.push(JSON.parse(request.body).requestId); return new Response("{", { status: 201 });
  }));
  await definitionRequest(body, "TEST-TRUNCATED", async (_url, request) => {
    ids.push(JSON.parse(request.body).requestId); return Response.json({ replayed: true });
  });
  assert.equal(ids[0], ids[1]);
});
