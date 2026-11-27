/**
 * The priority rules engine. Pure unit tests: no database, no HTTP.
 *
 * The customer's own urgency answer is an input, not the answer. These cases pin down
 * what the rules do with it, and the trace that explains each decision.
 *
 * Run:  npm test -- priority
 */
import { describe, expect, it } from 'vitest';
import { assessPriority, type PriorityInput } from '../../src/jobs/priority.ts';

const base: PriorityInput = {
  safetyRisk: 'NONE',
  severity: 'MINOR',
  impact: 'SINGLE_ROOM',
  statedUrgency: 'LOW',
  serviceIsSafetyCritical: false,
};

const assess = (overrides: Partial<PriorityInput> = {}) => assessPriority({ ...base, ...overrides });

describe('safety always wins', () => {
  it('escalates an immediate danger to emergency', () => {
    const result = assess({ safetyRisk: 'IMMEDIATE' });
    expect(result.priority).toBe('EMERGENCY');
    expect(result.safetyEscalated).toBe(true);
  });

  it('escalates even when the customer called it low priority', () => {
    const result = assess({ safetyRisk: 'IMMEDIATE', statedUrgency: 'LOW' });
    expect(result.priority).toBe('EMERGENCY');
    expect(result.safetyEscalated).toBe(true);
  });

  it('escalates a possible danger on a safety-critical service', () => {
    const result = assess({ safetyRisk: 'POSSIBLE', serviceIsSafetyCritical: true });
    expect(result.priority).toBe('EMERGENCY');
    expect(result.safetyEscalated).toBe(true);
  });

  it('lifts a possible danger to at least high on an ordinary service', () => {
    const result = assess({ safetyRisk: 'POSSIBLE' });
    expect(result.priority).toBe('HIGH');
    expect(result.safetyEscalated).toBe(false);
  });

  it('flags the contradiction when someone downplays a danger', () => {
    const result = assess({ safetyRisk: 'IMMEDIATE', statedUrgency: 'LOW' });
    expect(result.inconsistencyFlagged).toBe(true);
  });

  it('escalates without waiting for the flag to be reviewed', () => {
    const result = assess({ safetyRisk: 'IMMEDIATE', statedUrgency: 'LOW' });
    expect(result.inconsistencyFlagged).toBe(true);
    expect(result.priority).toBe('EMERGENCY');
  });
});

describe('scores decide the rest', () => {
  it('treats a minor single-room problem as low', () => {
    expect(assess().priority).toBe('LOW');
  });

  it('lifts a severe whole-property problem above low', () => {
    const result = assess({ severity: 'SEVERE', impact: 'WHOLE_PROPERTY' });
    expect(['MEDIUM', 'HIGH']).toContain(result.priority);
  });

  it('records the three scores separately so the reasoning can be audited', () => {
    const result = assess({ safetyRisk: 'POSSIBLE', severity: 'SEVERE', impact: 'WHOLE_PROPERTY' });
    expect(result.safetyRiskScore).toBeGreaterThan(0);
    expect(result.severityScore).toBeGreaterThan(0);
    expect(result.impactScore).toBeGreaterThan(0);
  });

  it('ranks a worse problem at least as high as a milder one', () => {
    const mild = assess({ severity: 'MINOR', impact: 'SINGLE_ROOM' });
    const worse = assess({ severity: 'SEVERE', impact: 'MULTIPLE_PROPERTIES' });
    const order = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'];
    expect(order.indexOf(worse.priority)).toBeGreaterThan(order.indexOf(mild.priority));
  });
});

describe('what the customer says', () => {
  it('can raise the priority by one step', () => {
    const quiet = assess({ severity: 'MODERATE', impact: 'WHOLE_PROPERTY' });
    const urgent = assess({
      severity: 'MODERATE',
      impact: 'WHOLE_PROPERTY',
      statedUrgency: 'HIGH',
    });
    const order = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'];
    expect(order.indexOf(urgent.priority)).toBe(order.indexOf(quiet.priority) + 1);
  });

  it('cannot reach emergency on its own, because that would let anyone jump the queue', () => {
    const result = assess({ statedUrgency: 'EMERGENCY' });
    expect(result.priority).not.toBe('EMERGENCY');
  });

  it('flags a claim that is far above what the answers describe', () => {
    const result = assess({ statedUrgency: 'EMERGENCY' });
    expect(result.inconsistencyFlagged).toBe(true);
  });

  it('does not flag a claim one step above the rules', () => {
    const result = assess({
      severity: 'MODERATE',
      impact: 'WHOLE_PROPERTY',
      statedUrgency: 'HIGH',
    });
    expect(result.inconsistencyFlagged).toBe(false);
  });

  it('never lowers the priority, however relaxed the customer sounds', () => {
    const result = assess({
      severity: 'SEVERE',
      impact: 'MULTIPLE_PROPERTIES',
      statedUrgency: 'LOW',
    });
    expect(result.priority).not.toBe('LOW');
  });
});

describe('the trace explains the outcome', () => {
  it('records every rule that fired, in order', () => {
    const result = assess({ safetyRisk: 'IMMEDIATE', statedUrgency: 'LOW' });
    expect(result.ruleTrace.length).toBeGreaterThan(1);
    for (const entry of result.ruleTrace) {
      expect(entry.rule).toBeTruthy();
      expect(entry.detail).toBeTruthy();
    }
  });

  it('names the safety rule when a job is escalated', () => {
    const result = assess({ safetyRisk: 'IMMEDIATE' });
    const rules = result.ruleTrace.map((entry) => entry.rule);
    expect(rules).toContain('SAFETY_IMMEDIATE');
  });

  it('explains in words a dispatcher can read, not just codes', () => {
    const result = assess({ safetyRisk: 'IMMEDIATE' });
    const safety = result.ruleTrace.find((entry) => entry.rule === 'SAFETY_IMMEDIATE');
    expect(safety?.detail.length).toBeGreaterThan(20);
  });

  it('ends with the final decision, so the last line is the answer', () => {
    const result = assess({ severity: 'SEVERE' });
    const last = result.ruleTrace.at(-1);
    expect(last?.rule).toBe('FINAL');
    expect(last?.detail).toContain(result.priority);
  });
});

describe('every combination stays sane', () => {
  it('always returns a valid level and never throws', () => {
    const levels = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'] as const;
    for (const safetyRisk of ['NONE', 'POSSIBLE', 'IMMEDIATE'] as const) {
      for (const severity of ['MINOR', 'MODERATE', 'SEVERE'] as const) {
        for (const impact of ['SINGLE_ROOM', 'WHOLE_PROPERTY', 'MULTIPLE_PROPERTIES'] as const) {
          for (const statedUrgency of levels) {
            for (const serviceIsSafetyCritical of [true, false]) {
              const result = assessPriority({
                safetyRisk,
                severity,
                impact,
                statedUrgency,
                serviceIsSafetyCritical,
              });
              expect(levels).toContain(result.priority);
              expect(result.ruleTrace.at(-1)?.rule).toBe('FINAL');
            }
          }
        }
      }
    }
  });
});
