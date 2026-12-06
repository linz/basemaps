import assert from 'node:assert';
import { afterEach, before, beforeEach, describe, it } from 'node:test';
import { gunzipSync, gzipSync } from 'zlib';

import { ConfigProviderMemory } from '@basemaps/config';
import { fsa, FsMemory } from '@chunkd/fs';
import { createSandbox } from 'sinon';

import { mockRequest } from '../../__tests__/xyz.util.js';
import { handler } from '../../index.js';
import { ConfigLoader } from '../../util/config.loader.js';

describe('/v1/sprites', () => {
  const memory = new FsMemory();
  const sandbox = createSandbox();
  const config = new ConfigProviderMemory();

  before(() => {
    fsa.register('fake-s3://assets/', memory);
  });

  beforeEach(() => {
    config.assets = 'fake-s3://assets/';
    sandbox.stub(ConfigLoader, 'getDefaultConfig').resolves(config);
  });

  afterEach(() => {
    memory.files.clear();
    sandbox.restore();
  });

  it('should fetch a json document', async () => {
    await Promise.all([
      fsa.write(new URL('fake-s3://assets/sprites/topographic.json'), Buffer.from(JSON.stringify({ test: true }))),
      fsa.write(new URL('fake-s3://assets/sprites/topographic.png'), Buffer.from('')),
    ]);
    const res = await handler.router.handle(mockRequest('/v1/sprites/topographic.json'));
    assert.equal(res.status, 200);
    assert.equal(res.header('content-type'), 'application/json');
    assert.equal(res.header('content-encoding'), undefined);
    assert.notEqual(res.header('etag'), undefined);
    assert.equal(res.header('cache-control'), 'public, max-age=604800, stale-while-revalidate=86400');

    assert.deepEqual(JSON.parse(Buffer.from(res.body, 'base64').toString()), { test: true });
  });

  it('should fetch a png', async () => {
    await Promise.all([
      fsa.write(new URL('fake-s3://assets/sprites/topographic.json'), Buffer.from(JSON.stringify({ test: true }))),
      fsa.write(new URL('fake-s3://assets/sprites/topographic@2x.png'), Buffer.from('')),
    ]);
    const res = await handler.router.handle(mockRequest('/v1/sprites/topographic@2x.png'));
    assert.equal(res.status, 200);
    assert.equal(res.header('content-type'), 'image/png');
    assert.notEqual(res.header('etag'), undefined);
    assert.equal(res.header('cache-control'), 'public, max-age=604800, stale-while-revalidate=86400');
  });

  it('should detect gziped files and set content-encoding', async () => {
    await fsa.write(
      new URL('fake-s3://assets/sprites/topographic.json'),
      gzipSync(Buffer.from(JSON.stringify({ test: true }))),
    );
    const res = await handler.router.handle(mockRequest('/v1/sprites/topographic.json'));
    assert.equal(res.status, 200);
    assert.equal(res.header('content-type'), 'application/json');
    assert.equal(res.header('content-encoding'), 'gzip');
    assert.notEqual(res.header('etag'), undefined);
    assert.equal(res.header('cache-control'), 'public, max-age=604800, stale-while-revalidate=86400');
    assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(res.body, 'base64')).toString()), { test: true });
  });

  it('should reject directory traversal in spriteName', async () => {
    await fsa.write(new URL('fake-s3://assets/secret.json'), Buffer.from(JSON.stringify({ secret: true })));

    const res = await handler.router.handle(mockRequest(`/v1/sprites/${encodeURIComponent('../secret.json')}`));
    assert.equal(res.status, 404);
  });
});
