import { describe, expect, it } from 'vitest';
import { describeError } from './describeError.js';

describe('describeError', () => {
  it('gives the name, code and HTTP status of an error and its causes', () => {
    const axiosError = Object.assign(new Error('Request failed'), {
      name: 'AxiosError',
      code: 'ERR_BAD_RESPONSE',
      response: { status: 502 },
    });

    expect(describeError(new Error('Conference API error', { cause: axiosError }))).toBe(
      'Error < AxiosError ERR_BAD_RESPONSE HTTP 502',
    );
  });

  it.each([
    ['the query of a MySQL error', { code: 'ER_DATA_TOO_LONG', sql: "VALUES ('SECRET')" }],
    ['the key in an S3 error', { AWSAccessKeyId: 'SECRET', $metadata: { httpStatusCode: 403 } }],
    ['the header of a Red5 error', { config: { headers: { Authorization: 'Bearer SECRET' } } }],
    ['the message', { message: 'SECRET' }],
  ])('leaves out %s', (_what, fields) => {
    const error = Object.assign(new Error('failed'), fields);

    expect(describeError(error)).not.toContain('SECRET');
    expect(describeError(new Error('outer', { cause: error }))).not.toContain('SECRET');
  });

  it('leaves out the text a JSON error quotes', () => {
    let error;
    try {
      JSON.parse('SECRET');
    } catch (e) {
      error = e;
    }

    expect(describeError(error)).toBe('SyntaxError');
  });

  it('stops at causes that go in circles', () => {
    const error = new Error('a');
    error.cause = error;

    expect(describeError(error).split(' < ')).toHaveLength(5);
  });

  it('takes something thrown that is not an error', () => {
    expect(describeError('SECRET')).toBe('string');
    expect(describeError(undefined)).toBe('');
  });
});
