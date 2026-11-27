/**
 * The permission matrix. Pure unit tests: no database, no HTTP.
 *
 * The matrix is the single place that answers "may this role do this?", so these tests
 * are the cheapest guard against the project's central rule quietly breaking.
 *
 * Run:  npm test -- permissions
 */
import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, can, permissionsFor } from '../../src/auth/permissions.ts';

describe('customers never reach technicians', () => {
  it('cannot read the technician directory', () => {
    expect(can('CUSTOMER', 'technician:read')).toBe(false);
  });

  it('cannot see who is assigned to their own job', () => {
    expect(can('CUSTOMER', 'assignment:read:any')).toBe(false);
    expect(can('CUSTOMER', 'assignment:read:own')).toBe(false);
  });

  it('cannot choose, propose or confirm an assignment', () => {
    expect(can('CUSTOMER', 'assignment:propose')).toBe(false);
    expect(can('CUSTOMER', 'assignment:confirm')).toBe(false);
  });

  it('holds no permission containing the word technician', () => {
    const held = permissionsFor('CUSTOMER').filter((p) => p.includes('technician'));
    expect(held).toEqual([]);
  });
});

describe('customers do their own work only', () => {
  it('can raise a request, track it and leave feedback', () => {
    expect(can('CUSTOMER', 'job:create')).toBe(true);
    expect(can('CUSTOMER', 'job:read:own')).toBe(true);
    expect(can('CUSTOMER', 'job:cancel:own')).toBe(true);
    expect(can('CUSTOMER', 'feedback:create')).toBe(true);
  });

  it('cannot read every job in the system', () => {
    expect(can('CUSTOMER', 'job:read:any')).toBe(false);
  });
});

describe('dispatchers control allocation', () => {
  it('can see technicians, propose and confirm', () => {
    expect(can('DISPATCHER', 'technician:read')).toBe(true);
    expect(can('DISPATCHER', 'assignment:propose')).toBe(true);
    expect(can('DISPATCHER', 'assignment:confirm')).toBe(true);
    expect(can('DISPATCHER', 'job:read:any')).toBe(true);
  });

  it('cannot verify a skill or change company policy, which are admin decisions', () => {
    expect(can('DISPATCHER', 'skill:verify')).toBe(false);
    expect(can('DISPATCHER', 'policy:manage')).toBe(false);
    expect(can('DISPATCHER', 'technician:manage')).toBe(false);
  });
});

describe('technicians see their own work only', () => {
  it('can read assigned work and report status or availability', () => {
    expect(can('TECHNICIAN', 'assignment:read:own')).toBe(true);
    expect(can('TECHNICIAN', 'job:status:update')).toBe(true);
    expect(can('TECHNICIAN', 'availability:report')).toBe(true);
  });

  it('cannot browse other technicians or the whole job queue', () => {
    expect(can('TECHNICIAN', 'technician:read')).toBe(false);
    expect(can('TECHNICIAN', 'job:read:any')).toBe(false);
    expect(can('TECHNICIAN', 'assignment:read:any')).toBe(false);
  });

  it('cannot assign work to itself', () => {
    expect(can('TECHNICIAN', 'assignment:propose')).toBe(false);
    expect(can('TECHNICIAN', 'assignment:confirm')).toBe(false);
  });
});

describe('admins', () => {
  it('hold every permission a dispatcher holds', () => {
    for (const permission of permissionsFor('DISPATCHER')) {
      expect(can('ADMIN', permission)).toBe(true);
    }
  });

  it('alone verify skills, read the audit log and set policy', () => {
    expect(can('ADMIN', 'skill:verify')).toBe(true);
    expect(can('ADMIN', 'audit:read')).toBe(true);
    expect(can('ADMIN', 'policy:manage')).toBe(true);
  });
});

describe('matrix integrity', () => {
  it('grants nothing by default: every permission is listed deliberately', () => {
    expect(can('CUSTOMER', 'not:a:real:permission' as never)).toBe(false);
  });

  it('gives every declared permission to at least one role, so none is dead', () => {
    const orphaned = ALL_PERMISSIONS.filter(
      (permission) =>
        !(['CUSTOMER', 'DISPATCHER', 'TECHNICIAN', 'ADMIN'] as const).some((role) =>
          can(role, permission),
        ),
    );
    expect(orphaned).toEqual([]);
  });
});
