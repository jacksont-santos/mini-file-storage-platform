// Reproducible, synthetic video for manually exploring the V4 Streaming Lab.
const { createReadStream } = require('node:fs');
const { stat, mkdir, writeFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const api = process.env.API_URL || 'http://127.0.0.1:3000';
async function json(path, options) {
  const response = await fetch(api + path, options);
  if (!response.ok)
    throw new Error(`${response.status}: ${await response.text()}`);
  return response.json();
}
async function main() {
  const buckets = await json('/buckets');
  const bucket =
    buckets.find((b) => b.name === 'v4-lab-demo') ||
    (await json('/buckets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'v4-lab-demo' }),
    }));
  const key = 'synthetic-720p.mp4';
  const query = new URLSearchParams({
    key,
    originalName: key,
    contentType: 'video/mp4',
  });
  let object;
  const existing = await fetch(
    `${api}/buckets/${bucket.id}/objects/by-key?${new URLSearchParams({ key })}`,
  );
  if (existing.ok) object = await existing.json();
  else if (existing.status === 404) {
    const path = resolve(__dirname, '../test/fixtures/v4-720.mp4');
    object = await json(`/buckets/${bucket.id}/objects?${query}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String((await stat(path)).size),
      },
      body: createReadStream(path),
      duplex: 'half',
    });
  } else throw new Error(`Cannot inspect demo object: ${existing.status}`);
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const state = await json(`/objects/${object.id}/video-processing`);
    if (state.status === 'FAILED') throw new Error(state.error);
    if (state.status === 'COMPLETED') {
      const demo = {
        bucketId: bucket.id,
        objectId: object.id,
        url: `http://127.0.0.1:5173/videos/${bucket.id}/${key}`,
        masterUrl: api + state.masterUrl,
      };
      await mkdir(resolve(__dirname, '../.validation'), { recursive: true });
      await writeFile(
        resolve(__dirname, '../.validation/v4-demo.json'),
        JSON.stringify(demo, null, 2),
      );
      console.log(JSON.stringify(demo, null, 2));
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('Worker did not finish the demo video in two minutes');
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
