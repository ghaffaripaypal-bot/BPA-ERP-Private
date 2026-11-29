import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {OperationBarrier} from '../deployment/node-host/barrier.mjs';
import {createHost} from '../deployment/node-host/http.mjs';

const assistant = '/api/erp-assistant';
const image = assistant + '/image';
const aliases = assistant + '/aliases';

async function openHost(t, routes, barrier = new OperationBarrier()) {
  const server = createHost({
    routes, barrier, publicDirectory: '.', origin: 'http://localhost',
    environment: 'liara-production', logger: {error() {}},
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return server.address().port;
}

function send(port, path, body, headers, method = 'POST') {
  return new Promise((resolve, reject) => {
    const request = http.request({port, host: '127.0.0.1', path, method, headers}, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          resolve({status: response.statusCode, body: JSON.parse(Buffer.concat(chunks))});
        } catch (error) {
          reject(error);
        } finally {
          request.destroy();
        }
      });
    });
    request.on('error', reject);
    request.setTimeout(1500, () => request.destroy(new Error('No early HTTP response')));
    if (body === undefined) request.flushHeaders();
    else request.end(body);
  });
}

test('host enforces exact assistant intake limits before sending to the route', {timeout: 7000}, async t => {
  const seen = [];
  const handler = {POST: async request => {
    const length = (await request.arrayBuffer()).byteLength;
    seen.push(length);
    return Response.json({length});
  }};
  const port = await openHost(t, {[assistant]: handler, [image]: handler, [aliases]: {...handler, DELETE: handler.POST}, '/api/other': handler});
  for (const [path, limit, code, method] of [
    [assistant, 4096, 'REQUEST_TOO_LARGE', 'POST'],
    [image, 4 * 1024 * 1024, 'IMAGE_TOO_LARGE', 'POST'],
    [aliases, 1024, 'ALIAS_BODY_TOO_LARGE', 'POST'],
    [aliases, 1024, 'ALIAS_BODY_TOO_LARGE', 'DELETE'],
  ]) {
    const fixed = await send(port, path, Buffer.alloc(limit), {'content-length': limit}, method);
    assert.deepEqual(fixed, {status: 200, body: {length: limit}});
    const chunked = await send(port, path, Buffer.alloc(limit), {'transfer-encoding': 'chunked'}, method);
    assert.deepEqual(chunked, fixed);
    const declared = await send(port, path, undefined, {'content-length': limit + 1}, method);
    assert.equal(declared.status, 413);
    assert.equal(declared.body.error.code, code);
    const over = await send(port, path, Buffer.alloc(limit + 1), {'transfer-encoding': 'chunked'}, method);
    assert.equal(over.status, 413);
    assert.equal(over.body.error.code, code);
  }
  assert.equal((await send(port, '/api/other', Buffer.alloc(4 * 1024 * 1024 + 1))).status, 200);
  assert.deepEqual(seen, [4096, 4096, 4194304, 4194304, 1024, 1024, 1024, 1024, 4194305]);
});

function deferred() {
  let resolve;
  const waiting = new Promise(done => { resolve = done; });
  return {waiting, resolve};
}

const encoder = new TextEncoder();
const streamResponse = stream => new Response(new ReadableStream(stream, {highWaterMark: 0}), {
  headers: {'Content-Type': 'application/x-ndjson'},
});

function post(port, path = assistant) {
  const request = http.request({port, host: '127.0.0.1', path, method: 'POST'});
  request.on('error', () => {}); // The two cancellation tests deliberately close the socket.
  request.end('{}');
  return request;
}

async function firstChunk(request) {
  const first = deferred();
  request.once('response', response => {
    response.once('data', chunk => first.resolve(chunk.toString()));
  });
  return first.waiting;
}

test('exclusive snapshots wait for assistant stream writes, but not unrelated streams', {timeout: 7000}, async t => {
  const barrier = new OperationBarrier();
  for (const [path, protectedStream] of [[assistant, true], ['/api/other', false]]) {
    const write = deferred();
    let continued = false;
    const events = [];
    const port = await openHost(t, {[path]: {POST: () => streamResponse({
      async pull(controller) {
        if (!continued) {
          continued = true;
          controller.enqueue(encoder.encode('first\n'));
          return;
        }
        await write.waiting;
        events.push('stream write');
        controller.close();
      },
    })}}, barrier);
    assert.equal(await firstChunk(post(port, path)), 'first\n');
    const snapshot = barrier.exclusive(async () => { events.push('snapshot'); });
    try {
      await nextTurn();
      assert.deepEqual(events, protectedStream ? [] : ['snapshot']);
    } finally {
      write.resolve();
      await snapshot;
    }
    await nextTurn();
    assert.deepEqual(events, protectedStream ? ['stream write', 'snapshot'] : ['snapshot', 'stream write']);
  }
});

for (const phase of ['before response', 'after response']) {
  test(`assistant socket disconnect ${phase} aborts work and waits for cleanup inside the snapshot barrier`, {timeout: 7000}, async t => {
    const barrier = new OperationBarrier();
    const entered = deferred();
    const aborted = deferred();
    const cancelled = deferred();
    const cleanup = deferred();
    const events = [];
    t.after(() => cleanup.resolve());
    const port = await openHost(t, {[assistant]: {POST: async request => {
      request.signal.addEventListener('abort', () => aborted.resolve(), {once: true});
      entered.resolve();
      if (phase === 'before response') await aborted.waiting;
      let started = false;
      return streamResponse({
        async pull(controller) {
          if (started) {
            await aborted.waiting;
            return;
          }
          started = true;
          controller.enqueue(encoder.encode('first\n'));
        },
        async cancel() {
          cancelled.resolve();
          await cleanup.waiting;
          events.push('cleaned');
        },
      });
    }}}, barrier);
    const request = post(port);
    if (phase === 'before response') await entered.waiting;
    else assert.equal(await firstChunk(request), 'first\n');
    request.destroy();
    const deadline = setTimeout(() => {
      aborted.resolve('not aborted');
      cancelled.resolve('not cancelled');
    }, 1300);
    try {
      assert.equal(await aborted.waiting, undefined);
      assert.equal(await cancelled.waiting, undefined);
      const snapshot = barrier.exclusive(async () => { events.push('snapshot'); });
      try {
        await nextTurn();
        assert.deepEqual(events, []);
      } finally {
        cleanup.resolve();
        await snapshot;
      }
      assert.deepEqual(events, ['cleaned', 'snapshot']);
    } finally {
      clearTimeout(deadline);
      cleanup.resolve();
    }
  });
}
