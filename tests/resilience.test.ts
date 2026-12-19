import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BugReportGuard,
  BUG_REPORT_LIMITS,
  createExceptionFingerprint,
  isBugReportFailure,
  type StorageLike,
} from '../src/services/bugReportGuard.ts';
import { RetryCircuit, retryTransient } from '../src/services/requestResilience.ts';

class MemoryStorage implements StorageLike {
  private values = new Map<string, string>();
  async getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    this.values.delete(key);
  }
}

test('transient sync errors get at most three jittered retries', async () => {
  let calls = 0;
  const delays: number[] = [];
  await assert.rejects(
    retryTransient(
      async () => {
        calls += 1;
        throw { status: 503 };
      },
      (error) => (error as { status: number }).status >= 500,
      {
        maxRetries: 3,
        delaysMs: [1000, 3000, 7000],
        random: () => 0.5,
        sleep: async (ms) => void delays.push(ms),
      }
    )
  );
  assert.equal(calls, 4);
  assert.deepEqual(delays, [1000, 3000, 7000]);
});

test('4xx sync failures including 429 are never retried', async () => {
  for (const status of [400, 401, 403, 429]) {
    let calls = 0;
    await assert.rejects(
      retryTransient(
        async () => {
          calls += 1;
          throw { status };
        },
        (error) => {
          const errorStatus = (error as { status: number }).status;
          return errorStatus === 0 || errorStatus >= 500;
        },
        {
          maxRetries: 3,
          delaysMs: [1000, 3000, 7000],
          sleep: async () => assert.fail(`${status} must not be retried`),
        }
      )
    );
    assert.equal(calls, 1);
  }
});

test('retry circuit deduplicates in-flight sync and blocks until manual reset', async () => {
  const circuit = new RetryCircuit<number>();
  let calls = 0;
  const operation = async () => {
    calls += 1;
    throw { status: 403 };
  };
  const policy = {
    maxRetries: 3,
    delaysMs: [1000, 3000, 7000],
    sleep: async () => assert.fail('403 must not be retried'),
  };
  const first = circuit.run(operation, () => false, policy);
  const second = circuit.run(operation, () => false, policy);
  assert.equal(first, second);
  await assert.rejects(first);
  await assert.rejects(circuit.run(operation, () => false, policy));
  assert.equal(calls, 1);
  circuit.reset();
  await assert.rejects(circuit.run(operation, () => false, policy));
  assert.equal(calls, 2);
});

test('exception fingerprints are deterministic and bind route, date, and top frame', () => {
  const exception = {
    name: 'TypeError',
    message: 'Cannot read property',
    stack: 'TypeError: Cannot read property\n    at render (App.tsx:3:4)',
    route: '/dashboard',
    now: Date.UTC(2026, 11, 18, 1),
  };
  assert.equal(
    createExceptionFingerprint(exception),
    createExceptionFingerprint(exception)
  );
  assert.notEqual(
    createExceptionFingerprint(exception),
    createExceptionFingerprint({ ...exception, route: '/payroll' })
  );
  assert.notEqual(
    createExceptionFingerprint(exception),
    createExceptionFingerprint({ ...exception, now: Date.UTC(2026, 11, 19) })
  );
});

test('bug-report endpoint and service failures are excluded from automatic reporting', () => {
  assert.equal(
    isBugReportFailure(new Error('failed'), {
      url: 'https://api.example.test/v1/bug-reports',
    }),
    true
  );
  assert.equal(
    isBugReportFailure(new Error('failed'), {
      source: 'report-transport',
    }),
    true
  );
  assert.equal(isBugReportFailure(new Error('ordinary app error')), false);
});

test('cross-instance fingerprint cooldown blocks duplicate exception reports', async () => {
  const storage = new MemoryStorage();
  const firstGuard = new BugReportGuard(storage);
  const secondGuard = new BugReportGuard(storage);
  const first = await firstGuard.reserve('fingerprint-1', 10_000);
  assert.equal(first.allowed, true);
  await first.release();
  const duplicate = await secondGuard.reserve('fingerprint-1', 10_001);
  assert.equal(duplicate.allowed, false);
  assert.equal(duplicate.reason, 'duplicate');
});

test('an active report reservation blocks re-entrant submissions until released', async () => {
  const guard = new BugReportGuard(new MemoryStorage());
  const first = await guard.reserve('fingerprint-a', 50_000);
  assert.equal(first.allowed, true);
  const reentrant = await guard.reserve('fingerprint-b', 50_001);
  assert.equal(reentrant.allowed, false);
  assert.equal(reentrant.reason, 'in-flight');
  await first.release();
  const next = await guard.reserve('fingerprint-b', 50_002);
  assert.equal(next.allowed, true);
  await next.release();
});

test('sliding window allows no more than five reports per minute', async () => {
  const guard = new BugReportGuard(new MemoryStorage());
  for (let index = 0; index < BUG_REPORT_LIMITS.maxPerMinute; index += 1) {
    const reservation = await guard.reserve(null, 100_000 + index);
    assert.equal(reservation.allowed, true);
    await reservation.release();
  }
  const blocked = await guard.reserve(null, 100_010);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'rate');
});

test('session report cap and 403/429/5xx circuit breaker are enforced', async () => {
  const storage = new MemoryStorage();
  const guard = new BugReportGuard(storage);
  let now = 1_000_000;
  for (let index = 0; index < BUG_REPORT_LIMITS.maxPerSession; index += 1) {
    const reservation = await guard.reserve(null, now);
    assert.equal(reservation.allowed, true);
    await reservation.release();
    now += BUG_REPORT_LIMITS.rateWindowMs + 1;
  }
  const sessionBlocked = await guard.reserve(null, now);
  assert.equal(sessionBlocked.allowed, false);
  assert.equal(sessionBlocked.reason, 'session');

  for (const status of [403, 429, 500, 503]) {
    await guard.reset(now);
    const reservation = await guard.reserve(null, now);
    assert.equal(reservation.allowed, true);
    await reservation.tripCircuit(status, now);
    await reservation.release();
    const circuitBlocked = await guard.reserve(null, now + 1);
    assert.equal(circuitBlocked.allowed, false);
    assert.equal(circuitBlocked.reason, 'circuit');
    assert.equal(circuitBlocked.retryAfterMs, BUG_REPORT_LIMITS.circuitOpenMs - 1);
  }
});
