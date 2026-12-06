import { fsa } from '@basemaps/shared';
import type { LambdaHttpRequest } from '@linzjs/lambda';
import { HttpHeader, LambdaHttpResponse } from '@linzjs/lambda';

import { ConfigLoader } from './config.loader.js';
import { isGzip } from './cotar.serve.js';
import { Etag } from './etag.js';
import { NotFound, NotModified } from './response.js';
import { resolveSafeUrl } from './safe.url.js';
import { CoSources } from './source.cache.js';

export class AssetProvider {
  /**
   * Assets can be ready from the following locations.
   *
   * /home/blacha/config/build/assets # Local File
   * /home/blacha/config/build/assets.tar.co # Local Cotar
   * s3://linz-baesmaps/assets/ # Remote location
   * s3://linz-basemaps/assets/assets-b4ff211a.tar.co # Remote Cotar
   */

  async get(url: URL, fileName: string): Promise<Buffer | null> {
    // get assets file from cotar
    if (url.pathname.endsWith('.tar.co')) return await this.getFromCotar(url, fileName);

    // get assets file for directory
    const filePath = resolveSafeUrl(url, fileName);
    if (filePath == null) return null;

    try {
      return await fsa.read(filePath);
    } catch (e) {
      if ((e as { code: number })?.code === 404) return null;
      throw e;
    }
  }

  async getFromCotar(path: URL, fileName: string): Promise<Buffer | null> {
    const cotar = await CoSources.getCotar(path);
    const data = await cotar.get(fileName);
    return data ? Buffer.from(data) : data;
  }

  /**
   *  Load a assets from local path or cotar returning the file back as a LambdaResponse
   *
   * This will also set two headers
   * - Content-Encoding if the file starts with gzip magic
   * - Content-Type from the parameter contentType
   */
  async serve(req: LambdaHttpRequest, file: string, contentType: string): Promise<LambdaHttpResponse> {
    const config = await ConfigLoader.load(req);
    if (config == null) return NotFound();
    if (config.assets == null) return NotFound();
    const buf = await assetProvider.get(fsa.toUrl(config.assets), file);
    if (buf == null) return NotFound();
    const cacheKey = Etag.key(buf);
    if (Etag.isNotModified(req, cacheKey)) return NotModified();

    const response = LambdaHttpResponse.ok().buffer(buf, contentType);
    response.header(HttpHeader.ETag, cacheKey);
    response.header(HttpHeader.CacheControl, 'public, max-age=604800, stale-while-revalidate=86400');
    if (isGzip(buf)) response.header(HttpHeader.ContentEncoding, 'gzip');
    return response;
  }
}

export const assetProvider = new AssetProvider();
