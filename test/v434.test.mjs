// v4.3.4: visits that got stuck after voiding an assessment, and false no-shows
import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
const K = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k]));
const fresh = () => {
  const S = P.emptyStore();
  const put = w => w.forEach(([c, id, d]) => S[K[c]].set(id, d));
  const apply = r => { put(r.writes); return r.result; };
  const id = apply(P.register(S, { noId: true, FullName: 'Test', Phone: '1', Address: 'x', Branch: 'KH' })).NationalID;
  return { S, put, apply, id };
};
const today = P.today(), yesterday = P.addDays(today, -1);
const appt = (id, date, x) => Object.assign({ ApptID: 'AP1', NationalID: id, ApptDate: date, Status: 'Scheduled', Purpose: 'Fitting', Branch: 'KH', Phase: 'Temporary', LinkedVisitID: '' }, x);

{ // assessment voided: the visit can still be recorded, and assessed again
  const { S, apply, id } = fresh();
  const v = apply(P.addVisit(S, { NationalID: id }));
  const a1 = apply(P.completeVisit(S, v, { SessionTypes: ['Assessment'], assessment: { Action: 'Other' } })).assessId;
  apply(P.voidRow(S, 'assess', a1, 'mistake'));
  assert.equal(apply(P.completeVisit(S, v, { SessionTypes: ['Physiotherapy'] })).assessId, '');
  assert.throws(() => P.completeVisit(S, v, { SessionTypes: ['Assessment'], assessment: {} }), /choose the Action/);
  const a2 = apply(P.completeVisit(S, v, { SessionTypes: ['Assessment'], assessment: { Action: 'Repair' } })).assessId;
  assert.ok(a2 && a2 !== a1); assert.equal(S.assess.get(a2).Action, 'Repair');
}
{ // "New visit" on the day of the appointment = checked in
  const { S, apply, id } = fresh();
  S.appts.set('AP1', appt(id, today));
  const v = apply(P.addVisit(S, { NationalID: id }));
  assert.equal(S.appts.get('AP1').Status, 'Attended'); assert.equal(S.appts.get('AP1').LinkedVisitID, v);
  assert.equal(S.visits.get(v).LinkedApptID, 'AP1'); assert.equal(S.visits.get(v).Phase, 'Temporary');
  apply(P.voidRow(S, 'visits', v, 'mistake')); // removing the arrival opens the appointment again
  assert.equal(S.appts.get('AP1').Status, 'Scheduled');
}
{ // visit first, appointment noticed later: pressing New visit again links it; Check in writes the appointment once
  const { S, apply, id } = fresh();
  const v = apply(P.addVisit(S, { NationalID: id }));
  S.appts.set('AP1', appt(id, today));
  const r = P.arrived(S, 'AP1'); assert.equal(r.writes.filter(w => w[0] === P.COLL.appts).length, 1);
  assert.equal(apply(P.addVisit(S, { NationalID: id })), v); assert.equal(S.appts.get('AP1').Status, 'Attended');
}
{ // appointments on other days and of other people are left alone
  const { S, apply, id } = fresh();
  S.appts.set('AP1', appt(id, P.addDays(today, 1))); S.appts.set('AP2', appt('T-000000', today, { ApptID: 'AP2' }));
  apply(P.addVisit(S, { NationalID: id }));
  assert.equal(S.appts.get('AP1').Status, 'Scheduled'); assert.equal(S.appts.get('AP2').Status, 'Scheduled');
}
{ // past appointments: came that day = Attended, did not come = No-show
  const { S, put, apply, id } = fresh();
  S.appts.set('AP1', appt(id, yesterday)); S.appts.set('AP2', appt('T-000000', yesterday, { ApptID: 'AP2' }));
  const v = apply(P.addVisit(S, { NationalID: id }));
  S.visits.set(v, Object.assign({}, S.visits.get(v), { VisitDate: yesterday }));
  put(P.noShowWrites(S));
  assert.equal(S.appts.get('AP1').Status, 'Attended'); assert.equal(S.appts.get('AP1').LinkedVisitID, v); assert.equal(S.visits.get(v).LinkedApptID, 'AP1');
  assert.equal(S.appts.get('AP2').Status, 'No-show');
}
console.log('v4.3.4 rules ok');
