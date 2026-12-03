import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrangebeardReporter, OrangebeardService } from '../src/index.js';

const TOKEN = 'obp_wdio_Token-1';

type Request = { method: string; path: string; authorization?: string; body: any; response?: any };

let server: Server;
let requests: Request[];
let options: Record<string, unknown>;

beforeEach(async () => {
  requests = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString();
      const path = req.url!;
      const body = text.startsWith('{') ? JSON.parse(text) : text;
      const response = path.endsWith('/suite/start')
        ? body.suiteNames.map((name: string) => ({ suiteUUID: randomUUID(), localSuiteName: name, fullSuitePath: [name] }))
        : randomUUID();
      requests.push({ method: req.method!, path, authorization: req.headers.authorization, body, response });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(response));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  options = {
    token: TOKEN,
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    project: 'proj',
    testset: 'wdio set',
    attributes: 'key:value;tag',
    stdout: true,
    writeStream: { write: () => true },
  };
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(async () => {
  delete process.env.ORANGEBEARD_WDIO_TESTRUN;
  vi.restoreAllMocks();
  await new Promise((resolve) => server.close(resolve));
});

const sent = (suffix: string) => requests.filter((r) => r.path.endsWith(suffix));
const named = (suffix: string, field: string, value: string) => sent(suffix).find((r) => r.body[field] === value)!;
const finishOf = (kind: 'test' | 'step', started: Request) =>
  requests.find((r) => r.path.endsWith(`/${kind}/finish/${started.response}`))!;

async function synchronised(reporter: OrangebeardReporter) {
  await vi.waitFor(() => expect(reporter.isSynchronised).toBe(true));
}

async function reportRun(drive: (reporter: any) => void) {
  const service = new OrangebeardService(options);
  await service.onPrepare();
  const reporter = new OrangebeardReporter(options);
  reporter.onRunnerStart({} as any);
  drive(reporter);
  await reporter.onRunnerEnd();
  await synchronised(reporter);
  await service.onComplete();
}

describe('Orangebeard WDIO listener', () => {
  it('starts and finishes one run with a personal access token', async () => {
    await reportRun(() => {});

    expect(requests.map((r) => `${r.method} ${r.path.replace(/[0-9a-f-]{36}/, '{id}')}`)).toEqual([
      'POST /listener/v3/proj/test-run/start',
      'PUT /listener/v3/proj/test-run/finish/{id}',
    ]);
    expect(requests.every((r) => r.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(requests[0].body).toMatchObject({
      testSetName: 'wdio set',
      attributes: [{ key: 'key', value: 'value' }, { value: 'tag' }],
    });
    expect(requests[1].path).toContain(requests[0].response);
  });

  it('reports a feature as suite, a scenario as test and its steps as steps', async () => {
    await reportRun((reporter) => {
      reporter.onSuiteStart({ uid: 'f', title: 'Feature', type: 'feature', tags: [{ name: '@area:login' }] });
      reporter.onSuiteStart({ uid: 's', title: 'Scenario', type: 'scenario', tags: [] });
      reporter.onTestStart({ uid: '1', title: 'Given' });
      reporter.onTestPass({ uid: '1', title: 'Given' });
      reporter.onTestStart({ uid: '2', title: 'Then' });
      reporter.onTestFail({ uid: '2', title: 'Then', errors: [new Error('\u001b[31mboom\u001b[39m')] });
      reporter.onSuiteEnd({ uid: 's' });
      reporter.onSuiteEnd({ uid: 'f' });
    });

    const run = sent('/test-run/start')[0].response;
    const suite = sent('/suite/start')[0];
    expect(suite.body).toMatchObject({ testRunUUID: run, suiteNames: ['Feature'], attributes: [{ key: 'area', value: 'login' }] });
    const scenario = named('/test/start', 'testName', 'Scenario');
    expect(scenario.body.suiteUUID).toBe(suite.response[0].suiteUUID);
    const given = named('/step/start', 'stepName', 'Given');
    const then = named('/step/start', 'stepName', 'Then');
    expect(then.body.testUUID).toBe(scenario.response);
    expect(finishOf('step', given).body.status).toBe('PASSED');
    expect(finishOf('step', then).body.status).toBe('FAILED');
    expect(finishOf('test', scenario).body.status).toBe('FAILED');
    const error = sent('/log')[0].body;
    expect(error).toMatchObject({ logLevel: 'ERROR', testUUID: scenario.response, stepUUID: then.response });
    expect(error.message).toContain('boom');
    expect(error.message).not.toContain('\u001b');
  });

  it('reports a test directly in a describe block, and a skipped one that never started', async () => {
    await reportRun((reporter) => {
      reporter.onSuiteStart({ uid: 'd', title: 'Describe' });
      reporter.onTestStart({ uid: '1', title: 'works' });
      reporter.onTestPass({ uid: '1', title: 'works' });
      reporter.onTestSkip({ uid: '2', title: 'pending' });
      reporter.onSuiteEnd({ uid: 'd' });
    });

    expect(finishOf('test', named('/test/start', 'testName', 'works')).body.status).toBe('PASSED');
    expect(finishOf('test', named('/test/start', 'testName', 'pending')).body.status).toBe('SKIPPED');
    expect(sent('/step/start')).toHaveLength(0);
  });

  it('does not let a failed attempt that is retried fail the scenario', async () => {
    await reportRun((reporter) => {
      reporter.onSuiteStart({ uid: 'f', title: 'Feature', type: 'feature' });
      reporter.onSuiteStart({ uid: 's', title: 'Scenario' });
      reporter.onTestStart({ uid: '1', title: 'flaky' });
      reporter.onTestRetry({ uid: '1', title: 'flaky', error: new Error('first attempt') });
      reporter.onTestStart({ uid: '1', title: 'flaky' });
      reporter.onTestPass({ uid: '1', title: 'flaky' });
      reporter.onSuiteEnd({ uid: 's' });
      reporter.onSuiteEnd({ uid: 'f' });
    });

    const steps = sent('/step/start');
    expect(steps.map((step) => finishOf('step', step).body.status).sort()).toEqual(['FAILED', 'PASSED']);
    expect(finishOf('test', named('/test/start', 'testName', 'Scenario')).body.status).toBe('PASSED');
    expect(sent('/log')[0].body.message).toContain('first attempt');
  });

  it.each([{ value: 'aGVsbG8=' }, { data: 'aGVsbG8=' }])('attaches a screenshot (%o)', async (result) => {
    await reportRun((reporter) => {
      reporter.onSuiteStart({ uid: 'd', title: 'Describe' });
      reporter.onTestStart({ uid: '1', title: 'works' });
      reporter.onAfterCommand({ command: 'takeScreenshot', result });
      reporter.onTestPass({ uid: '1', title: 'works' });
      reporter.onSuiteEnd({ uid: 'd' });
    });

    const attachment = sent('/attachment');
    expect(attachment).toHaveLength(1);
    expect(attachment[0].body).toContain('hello');
    expect(attachment[0].body).toContain(sent('/log')[0].response);
  });

  it('does not report, and does not hang, without a run started by the service', async () => {
    const reporter = new OrangebeardReporter(options);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    reporter.onRunnerStart({} as any);
    reporter.onSuiteStart({ uid: 'd', title: 'Describe' } as any);
    reporter.onTestStart({ uid: '1', title: 'works' } as any);
    reporter.onTestPass({ uid: '1', title: 'works' } as any);
    reporter.onSuiteEnd({ uid: 'd' } as any);
    await reporter.onRunnerEnd();

    await synchronised(reporter);
    expect(requests).toHaveLength(0);
  });
});
