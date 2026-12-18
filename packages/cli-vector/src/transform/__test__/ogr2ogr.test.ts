import assert from 'node:assert';
import type { TestContext } from 'node:test';
import { describe, it } from 'node:test';

import type { LogType } from '@basemaps/shared';
import { LogConfig } from '@basemaps/shared';
import type { CommandExecution, CommandExecutionResult } from '@linzjs/docker-command';
import { Command } from '@linzjs/docker-command';

import { GetTableNameMaxAttempts, getTableName } from '../ogr2ogr.js';

const Source = new URL('file:///tmp/cli-vector-test/50894.gpkg');
const ValidOutput = JSON.stringify({ layers: [{ name: 'nz_snares_island_lake_polygons_topo_125k' }] });

/**
 * Mock `Command.create` so every ogrinfo run returns the next scripted result
 *
 * @returns the list of arguments each mocked command was run with
 */
function mockOgrInfo(t: TestContext, results: Partial<CommandExecutionResult>[]): string[][] {
  const runs: string[][] = [];
  t.mock.method(Command, 'create', (executable: string) => {
    assert.equal(executable, 'ogrinfo');
    const execution = { args: [] as string[] } as unknown as CommandExecution;
    execution.run = (): Promise<CommandExecutionResult> => {
      runs.push(execution.args);
      const next = results[runs.length - 1];
      if (next == null) throw new Error(`Unexpected ogrinfo run ${runs.length}`);
      return Promise.resolve({ exitCode: 0, stdout: '', stderr: '', duration: 1, ...next } as CommandExecutionResult);
    };
    return execution;
  });
  return runs;
}

/** Wrap a logger so calls to `warn` can be inspected */
function mockLogger(t: TestContext): { logger: LogType; warnings: Record<string, unknown>[] } {
  const logger = LogConfig.get();
  const warnings: Record<string, unknown>[] = [];
  t.mock.method(logger, 'warn', (obj: Record<string, unknown>) => warnings.push(obj));
  return { logger, warnings };
}

describe('getTableName', () => {
  it('should return the first layer name', async (t) => {
    const runs = mockOgrInfo(t, [{ stdout: ValidOutput }]);
    const { logger, warnings } = mockLogger(t);

    const name = await getTableName(Source, logger);

    assert.equal(name, 'nz_snares_island_lake_polygons_topo_125k');
    assert.deepEqual(runs, [['-ro', '-q', '-json', Source.pathname]]);
    assert.equal(warnings.length, 0);
  });

  it('should retry and log when ogrinfo returns empty output', async (t) => {
    const runs = mockOgrInfo(t, [{ stdout: '', stderr: 'some gdal warning', duration: 101 }, { stdout: ValidOutput }]);
    const { logger, warnings } = mockLogger(t);

    const name = await getTableName(Source, logger);

    assert.equal(name, 'nz_snares_island_lake_polygons_topo_125k');
    assert.equal(runs.length, 2);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0]['attempt'], 1);
    assert.equal(warnings[0]['exitCode'], 0);
    assert.equal(warnings[0]['stdoutLength'], 0);
    assert.equal(warnings[0]['stderr'], 'some gdal warning');
    assert.equal(warnings[0]['duration'], 101);
    assert.equal(warnings[0]['fileSize'], null); // source file does not exist on disk
  });

  it('should retry when ogrinfo returns truncated output', async (t) => {
    const runs = mockOgrInfo(t, [{ stdout: '{"layers":[' }, { stdout: ValidOutput }]);
    const { logger, warnings } = mockLogger(t);

    assert.equal(await getTableName(Source, logger), 'nz_snares_island_lake_polygons_topo_125k');
    assert.equal(runs.length, 2);
    assert.equal(warnings[0]['stdout'], '{"layers":[');
  });

  it('should throw after the maximum number of attempts', async (t) => {
    const runs = mockOgrInfo(
      t,
      Array.from({ length: GetTableNameMaxAttempts }, () => ({ stdout: '' })),
    );
    const { logger, warnings } = mockLogger(t);

    await assert.rejects(getTableName(Source, logger), (err: Error) => {
      assert.match(err.message, /ogrinfo returned invalid JSON .* after 3 attempts/);
      assert.ok(err.cause instanceof SyntaxError);
      return true;
    });
    assert.equal(runs.length, GetTableNameMaxAttempts);
    assert.equal(warnings.length, GetTableNameMaxAttempts);
  });

  it('should not retry when ogrinfo fails', async (t) => {
    const runs = mockOgrInfo(t, [
      { exitCode: 1, stderr: 'ERROR 4: not recognized as being in a supported file format' },
    ]);
    const { logger } = mockLogger(t);
    t.mock.method(logger, 'fatal', () => {});

    await assert.rejects(getTableName(Source, logger), { message: 'Gdal failed to run' });
    assert.equal(runs.length, 1);
  });

  it('should not retry when there are no layers', async (t) => {
    const runs = mockOgrInfo(t, [{ stdout: JSON.stringify({ layers: [] }) }]);
    const { logger } = mockLogger(t);

    await assert.rejects(getTableName(Source, logger), { message: /No layers found/ });
    assert.equal(runs.length, 1);
  });
});
