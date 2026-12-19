// v4.3.7: counts by branch where it happened, one visit per person per day, appointments follow their visit.
import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
const KEY = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k]));
const apply = (S, r) => { r.writes.forEach(([c, id, d]) => S[KEY[c]].set(id, d)); return r.result; };
const t = P.today(), Y = t.slice(0, 4), range = { from: Y + '-01-01', to: Y + '-12-31' };
const tile = (S, br, name) => P.dashboard(S, { ...range, branch: br }).tiles.find(x => x[0] === name)[1];
const sec = (S, br, title) => P.report(S, { ...range, branch: br }).sections.find(x => x.title === title).rows;
const total = rows => rows.reduce((n, r) => n + Number(r[1]), 0);
const base = () => { const S = P.emptyStore(); apply(S, P.register(S, { NationalID: '123456782', FullName: 'Ahmad', Phone: '1', Address: 'x', Branch: 'KH', Limbs: [{ Limb: 'Right leg', Cause: 'Bombing', Level: 'Below knee' }] })); return S; };
const apptToday = (S, branch = 'KH') => { const id = apply(S, P.addAppointment(S, { NationalID: '123456782', ApptDate: P.addDays(t, 1), Purpose: 'Fitting' })); Object.assign(S.appts.get(id), { ApptDate: t, Branch: branch }); return id; };

// assessment, referral, discharge made at ZW for a KH person: ZW on the Dashboard and in the Detailed report
{ const S = base(); const vid = apply(S, P.addVisit(S, { NationalID: '123456782', Branch: 'ZW' }));
  apply(S, P.completeVisit(S, vid, { SessionTypes: ['Assessment'], assessment: { Action: P.DEFAULT_LISTS.AssessAction[0] } }));
  apply(S, P.addReferral(S, { NationalID: '123456782', Direction: 'Out', Organization: 'ICRC', Branch: 'ZW' }));
  apply(S, P.addClosure(S, { NationalID: '123456782', Reason: P.DEFAULT_LISTS.ClosureReason[0], Branch: 'ZW' }));
  for (const [br, n] of [['ZW', 1], ['KH', 0]]) {
    assert.equal(tile(S, br, 'P&O assessments'), n, 'dashboard assessments ' + br); assert.equal(total(sec(S, br, 'Assessments by number')), n, 'report assessments ' + br);
    assert.equal(tile(S, br, 'Referrals made'), n); assert.equal(total(sec(S, br, 'Referrals made')), n);
    assert.equal(tile(S, br, 'Discharged'), n); assert.equal(total(sec(S, br, 'Discharges by reason')), n);
    assert.equal(P.referralList(S, { branch: br }).length, n);
  }
  assert.equal(tile(S, 'KH', 'New beneficiaries'), 1); assert.equal(tile(S, 'ZW', 'New beneficiaries'), 0);
}
// the person moves KH → ZW: what happened before stays at KH (also rows saved before v4.3.7, without their own branch)
{ const S = base(); delete S.bens.get('123456782').RegBranch;
  const r = apply(S, P.addReferral(S, { NationalID: '123456782', Direction: 'Out', Organization: 'ICRC' })); delete S.refs.get(r).Branch;
  const before = ['KH', 'ZW'].map(b => [tile(S, b, 'New beneficiaries'), tile(S, b, 'Referrals made')]);
  apply(S, P.updateBen(S, '123456782', { Branch: 'ZW' }));
  assert.deepEqual(['KH', 'ZW'].map(b => [tile(S, b, 'New beneficiaries'), tile(S, b, 'Referrals made')]), before);
  assert.deepEqual(before, [[1, 1], [0, 0]]);
  apply(S, P.addReferral(S, { NationalID: '123456782', Direction: 'Out', Organization: 'MSF' }));
  assert.equal(tile(S, 'ZW', 'Referrals made'), 1, 'a new referral is at the new branch');
}
// one visit per person per day: two devices offline make the same visit ID (and the same assessment ID)
{ const S = base(); const A = structuredClone(S), B = structuredClone(S);
  const va = P.addVisit(A, { NationalID: '123456782' }).result, vb = P.addVisit(B, { NationalID: '123456782' }).result;
  assert.equal(va, vb);
  apply(S, P.addVisit(S, { NationalID: '123456782' }));
  apply(S, P.voidRow(S, 'visits', va, 'by mistake'));
  const v2 = apply(S, P.addVisit(S, { NationalID: '123456782' })); assert.equal(v2, va + '-2', 'after a voided visit the next ID');
  const S2 = base(); const v = apply(S2, P.addVisit(S2, { NationalID: '123456782' }));
  const a1 = P.completeVisit(structuredClone(S2), v, { SessionTypes: ['Assessment'], assessment: { Action: P.DEFAULT_LISTS.AssessAction[0] } }).result.assessId;
  const a2 = P.completeVisit(structuredClone(S2), v, { SessionTypes: ['Assessment'], assessment: { Action: P.DEFAULT_LISTS.AssessAction[0] } }).result.assessId;
  assert.equal(a1, a2);
}
// visit date changed after Check in: the old appointment is free again, one on the new day is linked
{ const S = base(); const ap = apptToday(S); const vid = apply(S, P.arrived(S, ap));
  const old = apply(S, P.addAppointment(S, { NationalID: '123456782', ApptDate: P.addDays(t, 1), Purpose: 'Fitting' })); Object.assign(S.appts.get(old), { ApptDate: P.addDays(t, -3) });
  apply(S, P.updateVisit(S, vid, Object.assign({}, S.visits.get(vid), { VisitDate: P.addDays(t, -3) })));
  assert.equal(S.appts.get(ap).Status, 'Scheduled'); assert.equal(S.appts.get(ap).LinkedVisitID, '');
  assert.equal(S.appts.get(old).Status, 'Attended'); assert.equal(S.visits.get(vid).LinkedApptID, old);
}
// visit branch changed: its assessment, device work and appointment move with it
{ const S = base(); const ap = apptToday(S); const vid = apply(S, P.arrived(S, ap));
  apply(S, P.completeVisit(S, vid, { SessionTypes: ['Assessment'], assessment: { Action: P.DEFAULT_LISTS.AssessAction[0] } }));
  apply(S, P.updateVisit(S, vid, Object.assign({}, S.visits.get(vid), { Branch: 'ZW' })));
  assert.equal(P.rows(S, 'assess')[0].Branch, 'ZW'); assert.equal(S.appts.get(ap).Branch, 'ZW');
  assert.equal(tile(S, 'ZW', 'P&O assessments'), 1); assert.equal(sec(S, 'ZW', 'Appointments')[0][1], 1);
}
// Start visit on a ZW device for a KH appointment: booked and attended both at ZW
{ const S = base(); const ap = apptToday(S, 'KH'); apply(S, P.addVisit(S, { NationalID: '123456782', Branch: 'ZW' }));
  assert.equal(S.appts.get(ap).Branch, 'ZW');
  const row = (br, s, r) => (sec(S, br, s).find(x => x[0] === r) || [0, 0])[1];
  assert.equal(row('ZW', 'Visits', 'Booked'), 1); assert.equal(row('ZW', 'Appointments', 'Attended'), 1); assert.equal(row('KH', 'Appointments', 'Attended'), 0);
}
console.log('count drift ok');
