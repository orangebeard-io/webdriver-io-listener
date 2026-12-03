<h1 align="center">
  <a href="https://github.com/orangebeard-io/webdriver-io-listener">
    <img src="https://raw.githubusercontent.com/orangebeard-io/webdriver-io-listener/master/.github/logo.svg" alt="Orangebeard.io postman Listener" height="200">
  </a>
  <br>Orangebeard.io WDIO Listener<br>
</h1>

<h4 align="center">Orangebeard listener (a service and reporter) for <a href="https://webdriver.io/" target="_blank" rel="noopener">WebdriverIO</a></h4>

<p align="center">
  <a href="https://www.npmjs.com/package/@orangebeard-io/wdio-orangebeard-reporter">
    <img src="https://img.shields.io/npm/v/@orangebeard-io/wdio-orangebeard-reporter.svg?style=flat-square"
      alt="NPM Version" />
  </a>
  <a href="https://github.com/orangebeard-io/webdriver-io-listener/actions">
    <img src="https://img.shields.io/github/actions/workflow/status/orangebeard-io/webdriver-io-listener/release.yml?style=flat-square"
      alt="Build Status" />
  </a>
  <a href="https://github.com/orangebeard-io/webdriver-io-listener/blob/master/LICENSE">
    <img src="https://img.shields.io/github/license/orangebeard-io/webdriver-io-listener?style=flat-square"
      alt="License" />
  </a>
</p>

<div align="center">
  <h4>
    <a href="https://orangebeard.io">Orangebeard</a> |
    <a href="#installation">Installation</a> |
    <a href="#configuration">Configuration</a>
  </h4>
</div>

## Installation

Requires WebdriverIO 9 or 10.

### Install the npm package

```shell
npm install --save-dev @orangebeard-io/wdio-orangebeard-reporter
```

## Configuration

In your WebdriverIO config file, import the service and the reporter and give both the same configuration:

```JavaScript
import { OrangebeardService, OrangebeardReporter } from '@orangebeard-io/wdio-orangebeard-reporter'

const orangebeardConfig = {
  endpoint: 'https://my.orangebeard.app',
  token: 'obp_YOUR_TOKEN',
  project: 'my_project',
  testset: 'WebdriverIO Test',
  description: 'A WDIO Test Run',
  attributes: 'branch:main;smoke'
}

export const config = {
  // ...
  reporters: [[OrangebeardReporter, orangebeardConfig]],
  services: [[OrangebeardService, orangebeardConfig]]
}
```

The service starts and finishes the test run; the reporter reports the results. Both are needed.

`token` is a personal access token with the `listener` scope, granted for your organization and project. The older listener token (UUID) still works, but is deprecated and stops working on 1 April 2027. Keep tokens out of your repository: any option can be left out of the configuration and provided through `orangebeard.json` or the environment variables `ORANGEBEARD_ENDPOINT`, `ORANGEBEARD_TOKEN`, `ORANGEBEARD_PROJECT`, `ORANGEBEARD_TESTSET`, `ORANGEBEARD_DESCRIPTION` and `ORANGEBEARD_ATTRIBUTES`. Options in the WebdriverIO config take precedence.

### Running

Now run your tests normally and get results in Orangebeard.

## Upgrading from 1.x

Version 2 supports WebdriverIO 9 and 10 only, and is an ES module. The configuration options are unchanged; the `debug` option no longer exists.
