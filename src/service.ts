import type { UUID } from 'node:crypto';
import OrangebeardAsyncV3Client from '@orangebeard-io/javascript-client';
import { LISTENER_ID, OrangebeardOptions, resolveConfig, TEST_RUN_ENV } from './config.js';

/** Launcher service: starts one test run before the workers start, and finishes it when all are done. */
export class OrangebeardService {
    private client?: InstanceType<typeof OrangebeardAsyncV3Client.OrangebeardClient>;
    private testRunUUID: UUID | null = null;

    constructor(
        private readonly options: OrangebeardOptions = {},
        _capabilities?: unknown,
        _config?: unknown,
    ) {}

    async onPrepare(): Promise<void> {
        delete process.env[TEST_RUN_ENV];
        const config = resolveConfig(this.options);
        this.client = new OrangebeardAsyncV3Client.OrangebeardClient(
            config.endpoint,
            config.token,
            config.project,
            LISTENER_ID,
        );
        this.testRunUUID = await this.client.startTestRun({
            testSetName: config.testset,
            description: config.description,
            startTime: new Date().toISOString(),
            attributes: config.attributes,
        });
        if (this.testRunUUID) {
            process.env[TEST_RUN_ENV] = this.testRunUUID;
        }
    }

    async onComplete(): Promise<void> {
        if (this.client && this.testRunUUID) {
            await this.client.finishTestRun(this.testRunUUID, { endTime: new Date().toISOString() });
            this.testRunUUID = null;
            delete process.env[TEST_RUN_ENV];
        }
    }
}
