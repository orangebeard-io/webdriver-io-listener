import { createRequire } from 'node:module';
import type { OrangebeardParameters } from '@orangebeard-io/javascript-client';

/** Set by the service in the launcher process, read by the reporter in every worker. */
export const TEST_RUN_ENV = 'ORANGEBEARD_WDIO_TESTRUN';
export const LISTENER_ID = 'WebdriverIO Listener';

export interface OrangebeardOptions {
    /** Base URL of Orangebeard, e.g. https://app.orangebeard.app */
    endpoint?: string;
    /** Personal access token with the listener scope (obp_...) */
    token?: string;
    project?: string;
    testset?: string;
    description?: string;
    /** Run attributes: "key:value;tag" */
    attributes?: string;
}

export type Attribute = { key?: string; value: string };

// orangebeard.json and ORANGEBEARD_* environment variables, as resolved by the client
const autoConfig: OrangebeardParameters = createRequire(import.meta.url)(
    '@orangebeard-io/javascript-client/dist/client/util/autoConfig',
).default;

export function parseAttribute(text: string): Attribute {
    const separator = text.indexOf(':');
    return separator < 0
        ? { value: text }
        : { key: text.slice(0, separator), value: text.slice(separator + 1) };
}

/** Options given to the service or reporter take precedence over orangebeard.json and the environment. */
export function resolveConfig(options: OrangebeardOptions): OrangebeardParameters {
    const attributes = options.attributes?.split(';').filter(Boolean).map(parseAttribute) ?? [];
    return {
        ...autoConfig,
        endpoint: options.endpoint ?? autoConfig.endpoint,
        token: options.token ?? autoConfig.token,
        project: options.project ?? autoConfig.project,
        testset: options.testset ?? autoConfig.testset,
        description: options.description ?? autoConfig.description,
        attributes: [...attributes, ...(autoConfig.attributes ?? [])] as OrangebeardParameters['attributes'],
    };
}
