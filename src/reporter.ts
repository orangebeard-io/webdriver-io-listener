import type { UUID } from 'node:crypto';
import { stripVTControlCharacters } from 'node:util';
import OrangebeardAsyncV3Client from '@orangebeard-io/javascript-client';
import type { Attachment, FinishTest, Log, StartTest } from '@orangebeard-io/javascript-client';
import WDIOReporter from '@wdio/reporter';
import type { AfterCommandArgs, RunnerStats, SuiteStats, TestStats } from '@wdio/reporter';
import { Attribute, LISTENER_ID, OrangebeardOptions, parseAttribute, resolveConfig, TEST_RUN_ENV } from './config.js';

type Status = 'PASSED' | 'FAILED' | 'SKIPPED';

/** The first suite level is an Orangebeard suite; every suite nested in it is a test containing steps. */
type Level =
    | { kind: 'suite'; uuid: UUID }
    | { kind: 'test'; uuid: UUID; suiteUUID: UUID; results: Status[] };

/** A running WebdriverIO test: an Orangebeard test, or a step when it runs inside a nested suite. */
type Item = { uid: string; testUUID: UUID; stepUUID?: UUID };

const now = () => new Date().toISOString();

function combine(results: Status[]): Status {
    if (results.includes('FAILED')) return 'FAILED';
    return results.length > 0 && results.every((status) => status === 'SKIPPED') ? 'SKIPPED' : 'PASSED';
}

function attributesOfTags(tags: SuiteStats['tags']): Attribute[] {
    return (tags ?? []).flatMap((tag) =>
        typeof tag === 'string' ? [] : [parseAttribute(tag.name.replace(/^@/, ''))],
    );
}

export class OrangebeardReporter extends WDIOReporter {
    private readonly settings: OrangebeardOptions;
    private client?: OrangebeardAsyncV3Client;
    private testRunUUID!: UUID;
    private levels: Level[] = [];
    private item?: Item;
    private rootSuite?: UUID;
    private synchronised = false;

    constructor(options: OrangebeardOptions & Record<string, any>) {
        super(options);
        this.settings = options;
    }

    // WebdriverIO keeps the worker alive until this returns true
    override get isSynchronised(): boolean {
        return this.synchronised;
    }

    override onRunnerStart(_runner: RunnerStats): void {
        const testRunUUID = process.env[TEST_RUN_ENV] as UUID | undefined;
        if (!testRunUUID) {
            console.warn(
                'Orangebeard: no test run was started, so nothing is reported. ' +
                    'Is OrangebeardService added to the services in the WebdriverIO configuration?',
            );
            return;
        }
        this.testRunUUID = testRunUUID;
        this.client = new OrangebeardAsyncV3Client(resolveConfig(this.settings), LISTENER_ID);
        // the run was started by the service, in another process
        this.client.uuidMap[testRunUUID] = testRunUUID;
    }

    override onSuiteStart(suite: SuiteStats): void {
        if (!this.client) return;
        const attributes = suite.type === 'feature' ? attributesOfTags(suite.tags) : [];
        const details = {
            description: suite.description,
            attributes: (attributes.length ? attributes : undefined) as StartTest['attributes'],
        };
        const parent = this.levels.at(-1);
        if (!parent) {
            this.levels.push({ kind: 'suite', uuid: this.startSuite(suite.title, details) });
        } else {
            const suiteUUID = parent.kind === 'suite' ? parent.uuid : parent.suiteUUID;
            const uuid = this.startTest(suiteUUID, suite.title, details);
            this.levels.push({ kind: 'test', uuid, suiteUUID, results: [] });
        }
    }

    override onSuiteEnd(_suite: SuiteStats): void {
        if (!this.client) return;
        if (this.item) this.finishItem('SKIPPED');
        const level = this.levels.pop();
        if (level?.kind === 'test') {
            this.finishTest(level.uuid, combine(level.results));
        }
    }

    override onTestStart(test: TestStats): void {
        if (!this.client) return;
        if (this.item) this.finishItem('SKIPPED');
        const level = this.levels.at(-1);
        if (level?.kind === 'test') {
            const stepUUID = this.client.startStep({
                testRunUUID: this.testRunUUID,
                testUUID: level.uuid,
                stepName: test.title,
                startTime: now(),
            });
            this.item = { uid: test.uid, testUUID: level.uuid, stepUUID };
        } else {
            this.rootSuite ??= level ? undefined : this.startSuite(this.client.config.testset);
            const suiteUUID = level ? level.uuid : this.rootSuite!;
            this.item = { uid: test.uid, testUUID: this.startTest(suiteUUID, test.title) };
        }
    }

    override onTestPass(_test: TestStats): void {
        if (this.item) this.finishItem('PASSED');
    }

    override onTestFail(test: TestStats): void {
        if (!this.item) return;
        this.logErrors(test);
        this.finishItem('FAILED');
    }

    override onTestRetry(test: TestStats): void {
        if (!this.item) return;
        this.logErrors(test);
        // the failed attempt does not decide the outcome of the enclosing test; the retry does
        this.finishItem('FAILED', false);
    }

    override onTestSkip(test: TestStats): void {
        if (!this.client) return;
        // pending tests are skipped without having been started
        if (this.item?.uid !== test.uid) this.onTestStart(test);
        this.finishItem('SKIPPED');
    }

    override onAfterCommand(command: AfterCommandArgs): void {
        const result = command.result as { value?: unknown; data?: unknown } | undefined;
        const image = result?.value ?? result?.data;
        if (!/screenshot$/i.test(command.command ?? '') || typeof image !== 'string' || !image) return;

        const target = this.logTarget();
        if (!target) return;
        const logUUID = this.log(target, 'Screenshot', 'INFO');
        this.client!.sendAttachment({
            file: { name: 'screenshot.png', content: Buffer.from(image, 'base64'), contentType: 'image/png' },
            metaData: { testRunUUID: this.testRunUUID, ...target, logUUID, attachmentTime: now() },
        } as Attachment);
    }

    override async onRunnerEnd(): Promise<void> {
        try {
            // the service finishes the run; this worker only has to deliver what it reported
            await Promise.all(Object.values(this.client?.promises ?? {}));
        } finally {
            this.synchronised = true;
        }
    }

    private startSuite(name: string, details: object = {}): UUID {
        return this.client!.startSuite({ testRunUUID: this.testRunUUID, suiteNames: [name], ...details })[0];
    }

    private startTest(suiteUUID: UUID, testName: string, details: object = {}): UUID {
        return this.client!.startTest({
            testRunUUID: this.testRunUUID,
            suiteUUID,
            testName,
            testType: 'TEST' as StartTest['testType'],
            startTime: now(),
            ...details,
        });
    }

    private finishTest(testUUID: UUID, status: Status): void {
        this.client!.finishTest(testUUID, {
            testRunUUID: this.testRunUUID,
            status: status as FinishTest['status'],
            endTime: now(),
        });
    }

    private finishItem(status: Status, countsForParent = true): void {
        const { testUUID, stepUUID } = this.item!;
        this.item = undefined;
        if (!stepUUID) {
            this.finishTest(testUUID, status);
            return;
        }
        this.client!.finishStep(stepUUID, {
            testRunUUID: this.testRunUUID,
            status: status as FinishTest['status'],
            endTime: now(),
        });
        const level = this.levels.at(-1);
        if (countsForParent && level?.kind === 'test') level.results.push(status);
    }

    /** The test, and step if any, that is currently running. */
    private logTarget(): { testUUID: UUID; stepUUID?: UUID } | undefined {
        if (this.item) {
            const { testUUID, stepUUID } = this.item;
            return { testUUID, stepUUID };
        }
        const level = this.levels.at(-1);
        return level?.kind === 'test' ? { testUUID: level.uuid } : undefined;
    }

    private logErrors(test: TestStats): void {
        const errors = test.errors?.length ? test.errors : test.error ? [test.error] : [];
        for (const error of errors) {
            this.log(this.logTarget()!, stripVTControlCharacters(error.stack || error.message || String(error)), 'ERROR');
        }
    }

    private log(target: { testUUID: UUID; stepUUID?: UUID }, message: string, level: 'INFO' | 'ERROR'): UUID {
        return this.client!.log({
            testRunUUID: this.testRunUUID,
            ...target,
            logTime: now(),
            message,
            logLevel: level,
            logFormat: 'PLAIN_TEXT',
        } as Log);
    }
}
