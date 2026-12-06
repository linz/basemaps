import assert from 'node:assert';
import { describe, it } from 'node:test';

import { resolveSafeUrl } from '../safe.url.js';

describe('resolveSafeUrl', () => {
  it('should resolve safe relative paths and ensure trailing slash on base', () => {
    const url = resolveSafeUrl(new URL('s3://linz-basemaps/imagery/123'), 'collection.json');
    assert.equal(url?.href, 's3://linz-basemaps/imagery/123/collection.json');

    const fontUrl = resolveSafeUrl(new URL('memory://assets/'), 'fonts/Roboto Thin/0-255.pbf');
    assert.equal(fontUrl?.href, 'memory://assets/fonts/Roboto%20Thin/0-255.pbf');

    const utf8Url = resolveSafeUrl(new URL('memory://assets/'), 'fonts/🦄 🌈/0-255.pbf');
    assert.equal(utf8Url?.href, new URL('memory://assets/fonts/🦄 🌈/0-255.pbf').href);

    const spriteUrl = resolveSafeUrl(new URL('fake-s3://assets/'), 'sprites/topographic@2x.png');
    assert.equal(spriteUrl?.href, 'fake-s3://assets/sprites/topographic@2x.png');
  });

  it('should return null for traversal, scheme overrides, or query/hash injection', () => {
    const base = new URL('s3://linz-basemaps/imagery/123/');
    assert.equal(resolveSafeUrl(base, ''), null);
    assert.equal(resolveSafeUrl(base, '.'), null);
    assert.equal(resolveSafeUrl(base, '..'), null);
    assert.equal(resolveSafeUrl(base, '../other.json'), null);
    assert.equal(resolveSafeUrl(base, '/other.json'), null);
    assert.equal(resolveSafeUrl(base, 'https://example.com/imagery/123/a.json'), null);
    assert.equal(resolveSafeUrl(base, 's3://other-bucket/imagery/123/a.json'), null);
    assert.equal(resolveSafeUrl(base, 'file:///etc/passwd'), null);
    assert.equal(resolveSafeUrl(base, '//other-bucket/imagery/123/a.json'), null);
    assert.equal(resolveSafeUrl(base, 'collection.json?foo=1'), null);
    assert.equal(resolveSafeUrl(base, 'collection.json#hash'), null);
    assert.equal(resolveSafeUrl(base, 'http://[invalid'), null);
  });
});
