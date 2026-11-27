/**
 * Decides how urgent a job is.
 *
 * The customer answers three questions about danger, severity and reach. Those answers
 * are inputs; the rules below produce the priority. The customer's own urgency label is
 * also an input, and a weak one, because otherwise everyone would mark everything urgent
 * and the queue would mean nothing.
 *
 * Every rule that fires is written to a trace, so a dispatcher can see why a job sits
 * where it does and can override it with a recorded reason.
 */

export type SafetyRisk = 'NONE' | 'POSSIBLE' | 'IMMEDIATE';
export type Severity = 'MINOR' | 'MODERATE' | 'SEVERE';
export type Impact = 'SINGLE_ROOM' | 'WHOLE_PROPERTY' | 'MULTIPLE_PROPERTIES';
export type PriorityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';

export type PriorityInput = {
  safetyRisk: SafetyRisk;
  severity: Severity;
  impact: Impact;
  statedUrgency: PriorityLevel;
  /** From the service catalogue, for example a gas leak or exposed live wiring. */
  serviceIsSafetyCritical: boolean;
};

export type RuleTraceEntry = {
  rule: string;
  detail: string;
};

export type PriorityAssessment = {
  priority: PriorityLevel;
  safetyRiskScore: number;
  severityScore: number;
  impactScore: number;
  safetyEscalated: boolean;
  inconsistencyFlagged: boolean;
  ruleTrace: RuleTraceEntry[];
};

const ORDER: readonly PriorityLevel[] = ['LOW', 'MEDIUM', 'HIGH', 'EMERGENCY'];

const SAFETY_SCORE: Record<SafetyRisk, number> = { NONE: 0, POSSIBLE: 5, IMMEDIATE: 10 };
const SEVERITY_SCORE: Record<Severity, number> = { MINOR: 1, MODERATE: 3, SEVERE: 6 };
const IMPACT_SCORE: Record<Impact, number> = {
  SINGLE_ROOM: 1,
  WHOLE_PROPERTY: 3,
  MULTIPLE_PROPERTIES: 5,
};

const rank = (level: PriorityLevel): number => ORDER.indexOf(level);
const atLeast = (a: PriorityLevel, b: PriorityLevel): PriorityLevel => (rank(a) >= rank(b) ? a : b);
const raiseOneStep = (level: PriorityLevel): PriorityLevel =>
  ORDER[Math.min(rank(level) + 1, ORDER.length - 1)]!;

/** Thresholds over a total that runs from 2 to 21. */
function levelFromTotal(total: number): PriorityLevel {
  if (total >= 15) return 'EMERGENCY';
  if (total >= 10) return 'HIGH';
  if (total >= 6) return 'MEDIUM';
  return 'LOW';
}

export function assessPriority(input: PriorityInput): PriorityAssessment {
  const trace: RuleTraceEntry[] = [];

  const safetyRiskScore = SAFETY_SCORE[input.safetyRisk];
  const severityScore = SEVERITY_SCORE[input.severity];
  const impactScore = IMPACT_SCORE[input.impact];
  const total = safetyRiskScore + severityScore + impactScore;

  let priority = levelFromTotal(total);
  let safetyEscalated = false;
  let inconsistencyFlagged = false;

  trace.push({
    rule: 'SCORES',
    detail:
      `Danger ${input.safetyRisk} scored ${safetyRiskScore}, ` +
      `severity ${input.severity} scored ${severityScore}, ` +
      `reach ${input.impact} scored ${impactScore}. Total ${total}, which is ${priority}.`,
  });

  // Safety outranks the totals. A danger reported now is treated as an emergency and
  // reviewed afterwards, because the cost of waiting is far higher than the cost of
  // sending someone to a false alarm.
  if (input.safetyRisk === 'IMMEDIATE') {
    priority = 'EMERGENCY';
    safetyEscalated = true;
    trace.push({
      rule: 'SAFETY_IMMEDIATE',
      detail:
        'The customer reported an immediate danger, so this is an emergency regardless ' +
        'of the other answers. A dispatcher reviews it, but it is escalated first.',
    });
  } else if (input.safetyRisk === 'POSSIBLE' && input.serviceIsSafetyCritical) {
    priority = 'EMERGENCY';
    safetyEscalated = true;
    trace.push({
      rule: 'SAFETY_POSSIBLE_CRITICAL',
      detail:
        'A possible danger was reported on a service the company marks safety critical, ' +
        'so it is treated as an emergency until someone confirms otherwise.',
    });
  } else if (input.safetyRisk === 'POSSIBLE') {
    const lifted = atLeast(priority, 'HIGH');
    if (lifted !== priority) {
      trace.push({
        rule: 'SAFETY_POSSIBLE',
        detail: `A possible danger was reported, so the priority is lifted to ${lifted}.`,
      });
      priority = lifted;
    }
  }

  const rulesBased = priority;
  const statedGap = rank(input.statedUrgency) - rank(rulesBased);

  // The customer gets a nudge, not the final say. One step up is enough to respect
  // someone who knows their own situation, without letting the label replace the facts.
  if (statedGap > 0 && !safetyEscalated) {
    priority = raiseOneStep(rulesBased);
    trace.push({
      rule: 'CUSTOMER_URGENCY',
      detail:
        `The customer called this ${input.statedUrgency} while the answers describe ` +
        `${rulesBased}. Raised one step to ${priority}; the label cannot raise it further.`,
    });
  }

  if (statedGap >= 2) {
    inconsistencyFlagged = true;
    trace.push({
      rule: 'INCONSISTENT_CLAIM',
      detail:
        `The customer called this ${input.statedUrgency} but the answers describe ` +
        `${rulesBased}. Flagged for a dispatcher to look at.`,
    });
  }

  if (safetyEscalated && rank(input.statedUrgency) < rank('HIGH')) {
    inconsistencyFlagged = true;
    trace.push({
      rule: 'DANGER_DOWNPLAYED',
      detail:
        `A danger was reported but the customer called the job ${input.statedUrgency}. ` +
        'Flagged, though the escalation stands and is not waiting on the review.',
    });
  }

  trace.push({
    rule: 'FINAL',
    detail: `Final priority is ${priority}.`,
  });

  return {
    priority,
    safetyRiskScore,
    severityScore,
    impactScore,
    safetyEscalated,
    inconsistencyFlagged,
    ruleTrace: trace,
  };
}
