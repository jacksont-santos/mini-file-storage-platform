const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

// Run only against the disposable compose.test.yaml stack.
const base = process.env.SMOKE_URL;
if (!base) throw new Error('SMOKE_URL is required');
async function call(path, options = {}) {
  return fetch(base + path, { ...options, signal: AbortSignal.timeout(30000) });
}
async function main() {
  const health = await call('/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  const index = await call('/videos');
  assert.equal(index.status, 200);
  const html = await index.text();
  const deep = await call('/videos/bucket/video.mp4');
  assert.equal(await deep.text(), html, 'SPA deep links must serve index.html');
  const asset = html.match(/src="(\/assets\/[^" ]+\.js)"/);
  assert.ok(asset, 'Production JS asset is linked');
  const script = await call(asset[1]);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('cache-control'), /immutable/);
  assert.ok(
    !(await script.text()).includes('http://127.0.0.1:3000'),
    'No local API fallback in the bundle',
  );
  assert.equal((await call('/assets/missing.js')).status, 404);
  assert.equal((await call('/client/')).status, 200);
  assert.equal((await call('/client/config')).status, 200);
  const legacyBuckets = await call('/buckets');
  assert.equal(legacyBuckets.status, 200);
  assert.ok(
    Array.isArray(await legacyBuckets.json()),
    'Legacy file client keeps its absolute API routes',
  );

  const created = await call('/api/buckets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `smoke-${randomUUID()}` }),
  });
  assert.equal(created.status, 201);
  const bucket = await created.json();
  let object;
  try {
    const upload = await call(
      `/api/buckets/${bucket.id}/objects?key=proxy.txt&originalName=proxy.txt&contentType=text/plain`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: '0123456789',
      },
    );
    assert.equal(upload.status, 200);
    object = await upload.json();
    const url = `/api/buckets/${bucket.id}/objects/${object.id}/download`;
    const range = await call(url, { headers: { Range: 'bytes=2-5' } });
    assert.equal(range.status, 206);
    assert.equal(range.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(range.headers.get('content-length'), '4');
    assert.equal(await range.text(), '2345');
    const invalid = await call(url, { headers: { Range: 'bytes=100-' } });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get('content-range'), 'bytes */10');
    assert.equal(await (await call(url)).text(), '0123456789');
  } finally {
    if (object)
      assert.equal(
        (
          await call(`/api/buckets/${bucket.id}/objects/${object.id}`, {
            method: 'DELETE',
          })
        ).status,
        204,
      );
    assert.equal(
      (await call(`/api/buckets/${bucket.id}`, { method: 'DELETE' })).status,
      204,
    );
  }
  console.log(
    'Production smoke passed: SPA, assets, API proxy, upload, download, 206, 416, deletion.',
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
