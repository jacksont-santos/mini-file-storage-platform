const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { File } = require('node:buffer');
const { webcrypto } = require('node:crypto');
globalThis.crypto ??= webcrypto;
const client = readFile(
  require('node:path').join(__dirname, '../client/transfers.js'),
  'utf8',
).then(
  (source) =>
    import(
      `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
    ),
);
const config = {
  maxFileSize: 100 * 1024 * 1024,
  minPartSize: 5 * 1024 * 1024,
  maxPartSize: 5 * 1024 * 1024,
  maxParts: 10000,
  parallelism: 3,
};
const file = new File([new Uint8Array(11 * 1024 * 1024)], 'test.bin', {
  lastModified: 123,
});

async function fixture(options = {}) {
  const { MultipartTransfer, sha256 } = await client;
  const parts = new Map();
  const snapshots = [];
  let saved,
    completing = false,
    active = 0,
    peak = 0;
  const request = async (path, { method = 'GET', body } = {}) => {
    if (method === 'POST' && path.endsWith('/multipart-uploads')) {
      assert.equal(body.expectedParts, 3);
      return { id: 'session' };
    }
    if (path.endsWith('/complete')) {
      assert.equal(active, 0);
      assert.equal(parts.size, 3);
      completing = true;
      return { id: 'session', size: file.size };
    }
    return {
      id: 'session',
      status: 'PENDING',
      expectedParts: 3,
      parts: [...parts.values()],
    };
  };
  const send = async (path, blob, { checksum, onProgress, signal }) => {
    const partNumber = Number(path.split('/').at(-1));
    active++;
    peak = Math.max(peak, active);
    try {
      onProgress(Math.floor(blob.size / 2));
      await new Promise((resolve) => setTimeout(resolve, 10));
      signal.throwIfAborted();
      assert.equal(await sha256(blob), checksum);
      onProgress(blob.size);
      const part = { partNumber, size: blob.size, checksum };
      parts.set(partNumber, part);
      if (options.ambiguous) throw new Error('Lost acknowledgement');
      return part;
    } finally {
      active--;
    }
  };
  const make = (overrides = {}) =>
    new MultipartTransfer({
      file,
      bucketId: 'bucket',
      config,
      onSession: (record) => (saved = record),
      onProgress: (state) => snapshots.push(state),
      onPhase() {},
      request,
      send,
      ...overrides,
    });
  return {
    make,
    parts,
    snapshots,
    get saved() {
      return saved;
    },
    get completing() {
      return completing;
    },
    get peak() {
      return peak;
    },
  };
}
test('multipart sends bounded slices concurrently and completes only after confirmations', async () => {
  const f = await fixture();
  await f.make().run();
  assert.equal(f.peak, 3);
  assert.equal(f.saved.expectedParts, 3);
  assert.equal(f.completing, true);
  assert.ok(f.snapshots.some((state) => state.sent > state.confirmed));
  const final = f.snapshots.at(-1);
  assert.equal(final.confirmed, file.size);
  assert.equal(final.parts, 3);
});
test('ambiguous responses are resolved by checking confirmed part digests', async () => {
  const f = await fixture({ ambiguous: true });
  await f.make().run();
  assert.equal(f.completing, true);
  assert.equal(f.parts.size, 3);
});
test('pause preserves the session and a later runner uploads only missing parts', async () => {
  const f = await fixture();
  let transfer;
  transfer = f.make({
    onProgress(state) {
      if (state.sent > 0) transfer.pause();
    },
  });
  await assert.rejects(transfer.run(), { name: 'AbortError' });
  assert.ok(f.saved);
  assert.equal(f.completing, false);
  await f.make({ record: f.saved }).run();
  assert.equal(f.completing, true);
});
test('resume verifies confirmed parts and rejects different file contents', async () => {
  const f = await fixture();
  await f.make().run();
  const different = new File([new Uint8Array(file.size).fill(1)], 'test.bin', {
    lastModified: 123,
  });
  await assert.rejects(
    f.make({ record: f.saved, file: different }).run(),
    /diferente/,
  );
});
test('failed part interrupts other workers and never completes', async () => {
  const f = await fixture();
  await assert.rejects(
    f
      .make({
        send: async () => {
          throw new Error('Storage failed');
        },
      })
      .run(),
    /Storage failed/,
  );
  assert.equal(f.completing, false);
});
test('download waits for disk writes, checks exact size, then closes', async () => {
  const { streamDownload } = await client;
  let writing = false,
    closed = false,
    bytes = 0;
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(3));
        controller.enqueue(new Uint8Array(2));
        controller.close();
      },
    }),
    { headers: { 'Content-Length': '5' } },
  );
  await streamDownload(
    response,
    {
      async write(chunk) {
        assert.equal(writing, false);
        writing = true;
        await new Promise((r) => setTimeout(r, 2));
        bytes += chunk.length;
        writing = false;
      },
      async close() {
        closed = true;
      },
      async abort() {
        assert.fail('Unexpected abort');
      },
    },
    () => {},
  );
  assert.equal(bytes, 5);
  assert.equal(closed, true);
});
test('truncated downloads abort the partial output instead of reporting success', async () => {
  const { streamDownload } = await client;
  let aborted = false;
  await assert.rejects(
    streamDownload(
      new Response(new Uint8Array(3), { headers: { 'Content-Length': '5' } }),
      {
        async write() {},
        async close() {
          assert.fail('Must not commit');
        },
        async abort() {
          aborted = true;
        },
      },
      () => {},
    ),
    /todos os bytes/,
  );
  assert.equal(aborted, true);
});
test('download cancellation aborts the file writer', async () => {
  const { streamDownload } = await client;
  const controller = new AbortController();
  let aborted = false;
  controller.abort();
  await assert.rejects(
    streamDownload(
      new Response(new Uint8Array(3)),
      {
        async write() {
          assert.fail('Must not write');
        },
        async close() {
          assert.fail('Must not close');
        },
        async abort() {
          aborted = true;
        },
      },
      () => {},
      controller.signal,
    ),
    { name: 'AbortError' },
  );
  assert.equal(aborted, true);
});
