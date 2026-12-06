import path from 'path';

import type { LambdaHttpRequest, LambdaHttpResponse } from '@linzjs/lambda';

import { assetProvider } from '../util/assets.provider.js';
import { NotFound } from '../util/response.js';

interface SpriteGet {
  Params: {
    spriteName: string;
  };
}

const Extensions = new Map<string, string>();
Extensions.set('.png', 'image/png');
Extensions.set('.json', 'application/json');

export async function spriteGet(req: LambdaHttpRequest<SpriteGet>): Promise<LambdaHttpResponse> {
  if (req.params.spriteName.includes('/') || req.params.spriteName.includes('..')) return NotFound();
  const extension = path.extname(req.params.spriteName);
  const mimeType = Extensions.get(extension);
  if (mimeType == null) return NotFound();

  return assetProvider.serve(req, `sprites/${req.params.spriteName}`, mimeType);
}
