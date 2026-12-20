// v4.3.11: a visit outcome "Referred to another organisation" (or assessment action "Refer out") saves a Pending referral.
import * as P from '../src/logic.js';
import assert from 'node:assert/strict';

const KEY_OF = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k]));
const apply = (S, r) => { r.writes.forEach(([c, id, d]) => S[KEY_OF[c]].set(id, d)); return r.result; };
const person = (S, id) => apply(S, P.register(S, { NationalID: id, FullName: 'Test ' + id, Phone: '1', Address: 'x', Branch: 'KH',
  Limbs: [{ Limb: 'Right leg', Cause: 'Bombing', Level: 'Below knee' }] }));
const OUT = 'Referred to another organisation', ID = '123456782';
const live = S => P.rows(S, 'refs').filter(P.isLive);

// Finish visit with the referral outcome: organisation required, then one Pending Out referral linked to the visit
{ const S = P.emptyStore(); person(S, ID); const vid = apply(S, P.addVisit(S, { NationalID: ID }));
  assert.throws(() => P.setVisitOutcome(S, vid, OUT, ''), /organisation/);
  apply(S, P.setVisitOutcome(S, vid, OUT, '', { Organization: 'ICRC', Reason: 'Upper limb' }));
  const r = live(S); assert.equal(r.length, 1);
  assert.equal(r[0].Direction, 'Out'); assert.equal(r[0].Organization, 'ICRC'); assert.equal(r[0].Outcome, 'Pending'); assert.equal(r[0].LinkedVisitID, vid);
  assert.equal(P.pendingReferrals(S).length, 1); assert.equal(P.referralList(S).length, 1);
  assert.equal(P.missingReferrals(S).length, 0);
  // saving the outcome again does not add a second referral
  apply(S, P.setVisitOutcome(S, vid, OUT, '')); assert.equal(live(S).length, 1);
}
// Record what happened with the outcome in the same form
{ const S = P.emptyStore(); person(S, ID); const vid = apply(S, P.addVisit(S, { NationalID: ID }));
  const res = apply(S, P.completeVisit(S, vid, { SessionTypes: [], VisitOutcome: OUT, referral: { Organization: 'MSF Belgium' } }));
  assert.ok(res.refId); assert.equal(live(S)[0].Organization, 'MSF Belgium');
}
// Assessment action "Refer out" also needs and saves the referral
{ const S = P.emptyStore(); person(S, ID); const vid = apply(S, P.addVisit(S, { NationalID: ID }));
  assert.throws(() => P.completeVisit(S, vid, { SessionTypes: ['Assessment'], assessment: { Action: 'Refer out' } }), /organisation/);
  apply(S, P.completeVisit(S, vid, { SessionTypes: ['Assessment'], assessment: { Action: 'Refer out' }, referral: { Organization: 'Hamad' } }));
  assert.equal(live(S).length, 1);
}
// Other outcomes: no referral, no question
{ const S = P.emptyStore(); person(S, ID); const vid = apply(S, P.addVisit(S, { NationalID: ID }));
  apply(S, P.setVisitOutcome(S, vid, 'Continuing with us', '')); assert.equal(live(S).length, 0);
}
// Old visits saved before the fix show in missingReferrals until a referral is added
{ const S = P.emptyStore(); person(S, ID); const vid = apply(S, P.addVisit(S, { NationalID: ID }));
  S.visits.set(vid, Object.assign({}, S.visits.get(vid), { VisitOutcome: OUT }));
  assert.equal(P.missingReferrals(S).length, 1);
  const v = S.visits.get(vid);
  apply(S, P.addReferral(S, { NationalID: ID, RefDate: v.VisitDate, Direction: 'Out', Organization: 'ICRC', LinkedVisitID: vid }));
  assert.equal(P.missingReferrals(S).length, 0);
}
// Edit visit: changing the outcome to referred asks for the organisation
{ const S = P.emptyStore(); person(S, ID); const vid = apply(S, P.addVisit(S, { NationalID: ID }));
  const v = S.visits.get(vid);
  const base = { VisitDate: v.VisitDate, Branch: v.Branch, SessionTypes: [], StaffNames: [], VisitOutcome: OUT };
  assert.throws(() => P.updateVisit(S, vid, base), /organisation/);
  apply(S, P.updateVisit(S, vid, Object.assign({}, base, { referral: { Organization: 'UK-Med' } })));
  assert.equal(live(S)[0].Organization, 'UK-Med');
}
console.log('referral tests passed');
