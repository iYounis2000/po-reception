// v4.3.9: undo a void, registration date, every field of a past appointment
import * as P from '../src/logic.js'; import assert from 'node:assert/strict';
const K = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k])), t = P.today(), ago = n => P.addDays(t, -n);
const apply = (S, r) => { r.writes.forEach(([c, i, d]) => S[K[c]].set(i, Object.freeze({ ...d }))); return r.result; };
const make = () => { const S = P.emptyStore(); S.cfg = P.defaultConfig(); const id = apply(S, P.register(S, { noId: true, FullName: 'T', Phone: '1', Address: 'x', Branch: 'KH', DateOfBirth: '2008-12-01', Gender: 'Male', Limbs: [{ Limb: 'Right leg', Cause: 'Bombing', Level: 'Below knee' }] })).NationalID; return [S, id]; };
const snap = S => JSON.stringify(['visits', 'assess', 'work', 'appts'].map(k => P.rows(S, k).map(r => ({ ...r, UpdatedAt: undefined, Notes: r.Notes || '' }))));
// a visit with an appointment, an assessment and device work: void and undo gives back exactly the same
{ const [S, id] = make(); const a = apply(S, P.addAppointment(S, { NationalID: id, ApptDate: t, Purpose: 'Fitting' })), v = apply(S, P.arrived(S, a));
  apply(S, P.completeVisit(S, v, { SessionTypes: ['Assessment', 'Fitting'], Notes: 'a | b', assessment: { Action: 'Waiting list', Notes: 'x' }, work: { WorkType: 'Repair prosthesis', Limbs: ['Right leg'] } }));
  const w2 = apply(S, P.addDeviceWork(S, { NationalID: id, WorkType: 'Maintain prosthesis', Limbs: ['Right leg'], LinkedVisitID: v })); apply(S, P.voidRow(S, 'work', w2, 'earlier mistake'));
  const before = snap(S); apply(S, P.voidRow(S, 'visits', v, 'mistake')); assert.notEqual(snap(S), before); assert.equal(S.appts.get(a).Status, 'Scheduled');
  apply(S, P.restoreRow(S, 'visits', v)); assert.equal(snap(S), before); assert.equal(S.work.get(w2).Status, 'Voided', 'voided on its own earlier: stays voided');
  assert.throws(() => P.restoreRow(S, 'visits', v), /not voided/);
  // only the assessment: the visit is ticked again
  const as = P.rows(S, 'assess')[0].AssessID; apply(S, P.voidRow(S, 'assess', as, 'm')); assert.equal(S.visits.get(v).SessionTypes, 'Fitting'); apply(S, P.restoreRow(S, 'assess', as)); assert.match(S.visits.get(v).SessionTypes, /Assessment/);
  // recorded again in between: refused
  apply(S, P.voidRow(S, 'assess', as, 'm')); apply(S, P.completeVisit(S, v, { SessionTypes: ['Assessment'], assessment: { Action: 'Other' } })); assert.throws(() => P.restoreRow(S, 'assess', as), /already has another/);
  apply(S, P.voidRow(S, 'visits', v, 'm')); assert.throws(() => P.restoreRow(S, 'assess', as), /voided too/); apply(S, P.addVisit(S, { NationalID: id })); assert.throws(() => P.restoreRow(S, 'visits', v), /already another visit/);
  for (const [k, r] of [['refs', P.addReferral(S, { NationalID: id, Direction: 'Out', Organization: 'X' })], ['closures', P.addClosure(S, { NationalID: id, Reason: 'Other' })], ['docs', P.addDocument(S, { NationalID: id, DocType: 'ID', FileURL: 'x' })]]) { const x = apply(S, r); apply(S, P.voidRow(S, k, x, 'm')); apply(S, P.restoreRow(S, k, x)); assert.equal(S[k].get(x).Status, 'OK'); assert.equal(S[k].get(x).Notes, ''); }
}
// registration date: the age at registration and the month follow
{ const [S, id] = make(); assert.equal(S.bens.get(id).AgeGroupAtReg, 'Adult'); apply(S, P.updateBen(S, id, { RegDate: ago(60) })); assert.equal(S.bens.get(id).RegDate, ago(60)); assert.equal(S.bens.get(id).AgeGroupAtReg, P.ageGroup(S, P.ageAt(S.bens.get(id), ago(60))));
  assert.equal(P.dashboard(S, { from: ago(5), to: t }).tiles[0][1], 0); assert.equal(P.dashboard(S, { from: ago(61), to: t }).tiles[0][1], 1);
  assert.throws(() => P.updateBen(S, id, { RegDate: P.addDays(t, 1) }), /future/); apply(S, P.updateBen(S, id, { Phone: '2', RegDate: '' })); assert.equal(S.bens.get(id).RegDate, ago(60)); }
// past appointment: every field, and the status agrees with the visits
{ const [S, id] = make(); const a = apply(S, P.addAppointment(S, { NationalID: id, ApptDate: t, Purpose: 'Fitting' })), v = apply(S, P.arrived(S, a)); apply(S, P.updateVisit(S, v, { ...S.visits.get(v), VisitDate: ago(3), Branch: 'ZW' }));
  const ed = x => apply(S, P.updatePastAppointment(S, a, { ...S.appts.get(a), ...x })), ap = () => S.appts.get(a);
  ed({ Status: 'Cancelled' }); assert.throws(() => ed({ Status: 'Attended' }), /needs a visit/); assert.throws(() => ed({ Status: 'Scheduled', ApptDate: ago(3) }), /today or later/);
  ed({ Status: 'Attended', ApptDate: ago(3), Phase: 'Definitive' }); assert.deepEqual([ap().Status, ap().LinkedVisitID, ap().Branch, ap().Phase, S.visits.get(v).LinkedApptID], ['Attended', v, 'ZW', 'Definitive', a]);
  ed({ Notes: 'n' }); assert.equal(ap().LinkedVisitID, v); assert.throws(() => ed({ Branch: 'KH' }), /branch of its visit/); assert.throws(() => ed({ ApptDate: ago(5) }), /needs a visit/);
  ed({ Status: 'No-show', ApptDate: ago(5), Branch: 'KH' }); assert.deepEqual([ap().Status, ap().LinkedVisitID, ap().Branch, ap().ApptDate, S.visits.get(v).LinkedApptID], ['No-show', '', 'KH', ago(5), '']);
  assert.throws(() => ed({ ApptDate: P.addDays(t, 2) }), /future/); ed({ Status: 'Scheduled', ApptDate: P.addDays(t, 2) }); assert.equal(ap().Status, 'Scheduled'); }
console.log('full edit ok');
