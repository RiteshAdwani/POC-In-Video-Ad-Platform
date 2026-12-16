import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAccessLogger, redactSensitiveQueryParams } from '../../src/lib/accessLog';
import { loggerOptions } from '../../src/lib/logger';
import {
  TEST_ACCESS_LOG_PATH,
  TEST_LOG_CENSOR,
  TEST_LOG_LEVEL,
  TEST_LOGGED_BEARER_TOKEN,
  TEST_LOGGED_COOKIE_VALUE,
  TEST_LOGGED_OAUTH_CODE,
  TEST_LOGGED_STATE,
} from '../helpers/test.constants';

let logLines: string[] = [];

/**
 * @description An app with the real access logger and logger settings, writing to logLines
 * instead of stdout. Its one route sets a cookie, like a login or an OAuth callback does.
 */
const buildLoggedApp = () => {
  const capturingLogger = pino(
    { ...loggerOptions, level: TEST_LOG_LEVEL },
    { write: (line: string) => logLines.push(line) },
  );
  const loggedApp = express();
  loggedApp.use(createAccessLogger(capturingLogger));
  loggedApp.get(TEST_ACCESS_LOG_PATH, (_req, res) => {
    res.cookie('session', TEST_LOGGED_COOKIE_VALUE).send();
  });
  return loggedApp;
};

/**
 * @description Calls the route with every kind of secret the access log could pick up, and
 * returns the line it logged.
 */
const requestWithSecrets = async () => {
  await request(buildLoggedApp())
    .get(TEST_ACCESS_LOG_PATH)
    .query({ code: TEST_LOGGED_OAUTH_CODE, state: TEST_LOGGED_STATE })
    .set('Authorization', TEST_LOGGED_BEARER_TOKEN)
    .set('Cookie', `session=${TEST_LOGGED_COOKIE_VALUE}`);
  expect(logLines).toHaveLength(1);
  return logLines[0];
};

describe('access log redaction', () => {
  beforeEach(() => {
    logLines = [];
  });

  it('never writes the cookie a response sets', async () => {
    const line = JSON.parse(await requestWithSecrets());

    expect(line.res.headers['set-cookie']).toBe(TEST_LOG_CENSOR);
  });

  it('never writes an OAuth code from the URL or the parsed query', async () => {
    const line = JSON.parse(await requestWithSecrets());

    expect(line.req.url).toContain(`code=${TEST_LOG_CENSOR}`);
    expect(line.req.query.code).toBe(TEST_LOG_CENSOR);
  });

  it('keeps the request headers that carry credentials out', async () => {
    const line = JSON.parse(await requestWithSecrets());

    expect(line.req.headers.authorization).toBe(TEST_LOG_CENSOR);
    expect(line.req.headers.cookie).toBe(TEST_LOG_CENSOR);
  });

  it('leaves no secret anywhere in the line', async () => {
    const line = await requestWithSecrets();

    expect(line).not.toContain(TEST_LOGGED_OAUTH_CODE);
    expect(line).not.toContain(TEST_LOGGED_COOKIE_VALUE);
    expect(line).not.toContain(TEST_LOGGED_BEARER_TOKEN);
  });

  it('keeps the parts of the URL that are not secret, so the line stays useful', async () => {
    const line = JSON.parse(await requestWithSecrets());

    expect(line.req.url).toContain(TEST_ACCESS_LOG_PATH);
    expect(line.req.url).toContain(`state=${TEST_LOGGED_STATE}`);
  });
});

describe('redactSensitiveQueryParams', () => {
  it.each([
    ['/cb?code=abc', `/cb?code=${TEST_LOG_CENSOR}`],
    ['/cb?state=s&code=abc&scope=email', `/cb?state=s&code=${TEST_LOG_CENSOR}&scope=email`],
    ['/cb?code=abc#fragment', `/cb?code=${TEST_LOG_CENSOR}#fragment`],
    ['/cb?zipcode=12345', '/cb?zipcode=12345'],
    ['/cb', '/cb'],
  ])('%s → %s', (url, expected) => {
    expect(redactSensitiveQueryParams(url)).toBe(expected);
  });
});
