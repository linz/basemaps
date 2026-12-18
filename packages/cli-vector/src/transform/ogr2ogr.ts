import { stat } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';

import { Epsg } from '@basemaps/geo';
import type { LogType } from '@basemaps/shared';
import { Command } from '@linzjs/docker-command';

import type { Layer } from '../schema-loader/schema.js';

/**
 * ogr2ogr GeoJSONSeq usage, return cmd for ogr2ogr
 *
 * @returns {cmd: string, args: string[]} cmd and arguments for ogr2ogr
 */
export async function ogr2ogrNDJson(input: URL, output: URL, layer: Layer, logger: LogType): Promise<void> {
  const cmd = Command.create('ogr2ogr');

  cmd.args.push('-f', 'GeoJSONSeq');
  cmd.args.push(output.pathname);
  cmd.args.push('-t_srs', Epsg.Wgs84.toEpsgString());

  // Calculate area for lake polygons
  if (layer.includeDerivedArea) {
    const table = await getTableName(input, logger);
    cmd.args.push('-dialect', 'SQLite');
    cmd.args.push('-sql', `SELECT *, ST_Area(geom) AS _derived_area FROM "${table}"`);
  }

  cmd.args.push(input.pathname);

  const res = await cmd.run();
  if (res.exitCode !== 0) {
    logger.fatal({ Gdal: res }, 'Failure');
    throw new Error('Gdal failed to run');
  }
}

/** Number of times to run ogrinfo before giving up on unparseable output */
export const GetTableNameMaxAttempts = 3;
/** Base delay between ogrinfo attempts, multiplied by the attempt number */
export const GetTableNameRetryDelayMs = 250;

/** Maximum number of characters of ogrinfo output to include in a log line */
const MaxLoggedOutput = 1000;

export async function getTableName(input: URL, logger: LogType): Promise<string> {
  for (let attempt = 1; attempt <= GetTableNameMaxAttempts; attempt++) {
    const cmd = Command.create('ogrinfo');

    cmd.args.push('-ro');
    cmd.args.push('-q');
    cmd.args.push('-json');
    cmd.args.push(input.pathname);

    const res = await cmd.run();

    if (res.exitCode !== 0) {
      logger.fatal({ Gdal: res }, 'Failure');
      throw new Error('Gdal failed to run');
    }

    let info: { layers?: { name: string }[] };
    try {
      info = JSON.parse(res.stdout) as { layers?: { name: string }[] };
    } catch (err) {
      // ogrinfo has been seen to occasionally exit successfully with no (or truncated) output under load,
      // log everything we know about the run so the cause can be diagnosed, then try again
      const fileSize = await stat(input).then(
        (s) => s.size,
        () => null,
      );
      logger.warn(
        {
          source: input.href,
          attempt,
          maxAttempts: GetTableNameMaxAttempts,
          exitCode: res.exitCode,
          duration: res.duration,
          fileSize,
          stdoutLength: res.stdout.length,
          stdout: res.stdout.slice(0, MaxLoggedOutput),
          stderr: res.stderr.slice(0, MaxLoggedOutput),
          err,
        },
        'GetTableName:InvalidJson',
      );
      if (attempt >= GetTableNameMaxAttempts) {
        throw new Error(
          `ogrinfo returned invalid JSON for ${input.pathname} after ${GetTableNameMaxAttempts} attempts`,
          { cause: err },
        );
      }
      await setTimeout(GetTableNameRetryDelayMs * attempt);
      continue;
    }

    if (info.layers == null || info.layers.length === 0) {
      throw new Error(`No layers found in ${input.pathname}`);
    }

    if (attempt > 1) logger.info({ source: input.href, attempt }, 'GetTableName:Recovered');
    return info.layers[0].name; // Return the first layer name
  }

  // Unreachable, the final attempt either returns or throws
  throw new Error(`Failed to read table name from ${input.pathname}`);
}
