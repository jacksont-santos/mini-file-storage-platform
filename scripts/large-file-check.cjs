/* Run npm run build first. Generates only a temporary file and deletes its own fixtures. */
require('dotenv/config');
const { fork } = require('node:child_process');
const { createReadStream, createWriteStream } = require('node:fs');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { request } = require('node:http');
const { Readable, Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createHash, randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const mib = Number(process.argv[2] || 512);
if (!Number.isInteger(mib) || mib < 1 || mib > 10240)
  throw new Error('Choose 1..10240 MiB');
const port = Number(process.env.VALIDATION_PORT || 3101);
let child, bucket, session, directory;
const objects = [];
let latest,
  peak = 0,
  baseline = 0;
let logs = '';
function call(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      { hostname: '127.0.0.1', port, method, path, headers },
      resolve,
    );
    req.on('error', reject);
    if (body instanceof Readable) pipeline(body, req).catch(reject);
    else req.end(body);
  });
}
async function json(method, path, input) {
  const body = input === undefined ? undefined : JSON.stringify(input);
  const res = await call(
    method,
    path,
    body,
    body === undefined
      ? {}
      : {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
  );
  let text = '';
  for await (const chunk of res) text += chunk;
  assert.ok(
    res.statusCode >= 200 && res.statusCode < 300,
    `${method} ${path}: ${res.statusCode} ${text}`,
  );
  return text ? JSON.parse(text) : undefined;
}
async function fileUpload(path, file, start, end, checksum) {
  const res = await call('PUT', path, createReadStream(file, { start, end }), {
    'Content-Type': 'application/octet-stream',
    'Content-Length': end - start + 1,
    ...(checksum ? { 'X-Checksum-Sha256': checksum } : {}),
  });
  let text = '';
  for await (const chunk of res) text += chunk;
  assert.equal(res.statusCode, 200, text);
  return JSON.parse(text);
}
async function hashDownload(object) {
  const res = await call(
    'GET',
    `/buckets/${bucket.id}/objects/${object.id}/download`,
  );
  assert.equal(res.statusCode, 200);
  const hash = createHash('sha256');
  let bytes = 0;
  await pipeline(
    res,
    new Writable({
      write(chunk, _enc, cb) {
        hash.update(chunk);
        bytes += chunk.length;
        cb();
      },
    }),
  );
  assert.equal(bytes, object.size);
  return hash.digest('hex');
}
async function main() {
  // Refuse an occupied port; never attach measurements to an unrelated process.
  const net = require('node:net');
  await new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
  directory = await mkdtemp(join(tmpdir(), 'mini-s3-large-'));
  const file = join(directory, 'generated.bin');
  const size = mib * 1024 * 1024;
  const hash = createHash('sha256');
  await pipeline(
    Readable.from(
      (function* () {
        const chunk = Buffer.alloc(64 * 1024, 90);
        for (let i = 0; i < size / chunk.length; i++) {
          hash.update(chunk);
          yield chunk;
        }
      })(),
    ),
    createWriteStream(file),
  );
  const checksum = hash.digest('hex');
  child = fork(join(__dirname, 'validation-server.cjs'), [], {
    env: { ...process.env, PORT: String(port) },
    silent: true,
  });
  child.on('message', (message) => {
    if (message.memory) {
      latest = message.memory;
      peak = Math.max(peak, latest.rss);
    }
  });
  for (const output of [child.stdout, child.stderr])
    output.on('data', (chunk) => {
      logs = (logs + chunk).slice(-8000);
    });
  for (let attempt = 0; ; attempt++) {
    try {
      await json('GET', '/buckets');
      break;
    } catch (error) {
      if (attempt > 100 || child.exitCode !== null)
        throw new Error(`Server did not start: ${logs}`, { cause: error });
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  baseline = latest?.rss || 0;
  peak = baseline;
  bucket = await json('POST', '/buckets', { name: `large-${randomUUID()}` });
  let started = Date.now();
  const object = await fileUpload(
    `/buckets/${bucket.id}/objects?key=large.bin`,
    file,
    0,
    size - 1,
    checksum,
  );
  objects.push(object.id);
  assert.equal(object.checksum, checksum);
  const uploadMs = Date.now() - started;
  started = Date.now();
  assert.equal(await hashDownload(object), checksum);
  const downloadMs = Date.now() - started;
  const range = await call(
    'GET',
    `/buckets/${bucket.id}/objects/${object.id}/download`,
    undefined,
    { Range: 'bytes=0-999' },
  );
  assert.equal(range.statusCode, 206);
  assert.equal(range.headers['content-range'], `bytes 0-999/${size}`);
  let rangeBytes = 0;
  for await (const chunk of range) rangeBytes += chunk.length;
  assert.equal(rangeBytes, 1000);
  const partSize = Math.min(
    Number(process.env.MULTIPART_MAX_PART_SIZE || 67108864),
    32 * 1024 * 1024,
  );
  const count = Math.ceil(size / partSize);
  session = await json('POST', `/buckets/${bucket.id}/multipart-uploads`, {
    key: 'multipart.bin',
    expectedParts: count,
    checksum,
  });
  started = Date.now();
  const sendPart = (part) =>
    fileUpload(
      `/multipart-uploads/${session.id}/parts/${part}`,
      file,
      (part - 1) * partSize,
      Math.min(size, part * partSize) - 1,
    );
  // Send final part first; rediscover progress, then resume missing parts in parallel.
  await sendPart(count);
  const status = await json('GET', `/multipart-uploads/${session.id}`);
  const confirmed = new Set(status.parts.map((p) => p.partNumber));
  const pending = Array.from({ length: count }, (_, index) => index + 1).filter(
    (p) => !confirmed.has(p),
  );
  for (let i = 0; i < pending.length; i += 3)
    await Promise.all(pending.slice(i, i + 3).map(sendPart));
  const final = await json('POST', `/multipart-uploads/${session.id}/complete`);
  objects.push(final.id);
  assert.equal(final.checksum, checksum);
  assert.equal(await hashDownload(final), checksum);
  const result = {
    fileMiB: mib,
    bytes: size,
    checksum,
    uploadMs,
    downloadMs,
    multipartAndDownloadMs: Date.now() - started,
    parts: count,
    parallelism: 3,
    apiBaselineRssMiB: +(baseline / 1048576).toFixed(1),
    apiPeakRssMiB: +(peak / 1048576).toFixed(1),
    apiRssGrowthMiB: +((peak - baseline) / 1048576).toFixed(1),
    range: '206, bytes 0-999, 1000 bytes',
    integrity: 'all SHA-256 checks passed',
  };
  console.log(JSON.stringify(result, null, 2));
}
main()
  .catch((error) => {
    console.error(error);
    console.error(logs);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      if (session) {
        const status = await json('GET', `/multipart-uploads/${session.id}`);
        if (status.status === 'PENDING')
          await json('DELETE', `/multipart-uploads/${session.id}`);
      }
      for (const id of objects)
        await json('DELETE', `/buckets/${bucket.id}/objects/${id}`);
      if (bucket) await json('DELETE', `/buckets/${bucket.id}`);
    } finally {
      if (child) {
        const exited = new Promise((resolve) => child.once('exit', resolve));
        child.kill();
        await exited;
      }
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  });
