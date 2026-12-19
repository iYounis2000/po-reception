// Review fixes (Dec 2026): false no-shows, voided assessment blocking Record.
import * as P from '../src/logic.js';
import assert from 'node:assert/strict';

const KEY_OF = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k]));
const fresh = () => P.emptyStore();
const apply = (S, r) => { r.writes.forEach(([c, id, d]) => S[KEY_OF[c]].set(id, d)); return r.result; };
const t = P.today(), yday = P.addDays(t, -1);
const person = (S, id) => apply(S, P.register(S, { NationalID: id, FullName: 'Test ' + id, Phone: '1', Address: 'x', Branch: 'KH',
  Limbs: [{ Limb: 'Right leg', Cause: 'Bombing', Level: 'Below knee' }] }));
let seq = 0;
const appt = (S, id, date, status = 'Scheduled') => { const a = { ApptID: 'AP-' + (++seq), NationalID: id, ApptDate: date, ApptSlot: '09:00', Branch: 'KH', Purpose: 'Fitting', Status: status, LinkedVisitID: '', CreatedAt: '' }; S.appts.set(a.ApptID, a); return a.ApptID; };

// 6 · "+ New visit" / "Start visit" on a day with an appointment: the appointment becomes Attended and is linked
{ const S = fresh(); person(S, '123456782'); const ap = appt(S, '123456782', t);
  const vid = apply(S, P.addVisit(S, { NationalID: '123456782' }));
  assert.equal(S.appts.get(ap).Status, 'Attended');
  assert.equal(S.appts.get(ap).LinkedVisitID, vid);
  assert.equal(S.visits.get(vid).LinkedApptID, ap);
  assert.equal(P.todayView(S).expected.length, 0, 'no longer listed as expected');
  assert.equal(P.noShowWrites(S).length, 0);
}
// 6 · visit already open (walk-in first), appointment added later the same day, Start visit again: linked, no duplicate visit
{ const S = fresh(); person(S, '123456782');
  const vid = apply(S, P.addVisit(S, { NationalID: '123456782' }));
  const ap = appt(S, '123456782', t);
  assert.equal(apply(S, P.addVisit(S, { NationalID: '123456782' })), vid);
  assert.equal(S.appts.get(ap).Status, 'Attended');
  assert.equal(S.visits.get(vid).LinkedApptID, ap);
  assert.equal(P.rows(S, 'visits').length, 1);
}
// 6 · a visit recorded for a past day fixes that day's No-show
{ const S = fresh(); person(S, '123456782'); const ap = appt(S, '123456782', yday, 'No-show');
  apply(S, P.addVisit(S, { NationalID: '123456782', VisitDate: yday }));
  assert.equal(S.appts.get(ap).Status, 'Attended');
}
// 6 · Check in still works as before, and other people's / cancelled appointments are left alone
{ const S = fresh(); person(S, '123456782'); person(S, '000000018');
  const mine = appt(S, '123456782', t), other = appt(S, '000000018', t), canc = appt(S, '123456782', t, 'Cancelled');
  const vid = apply(S, P.arrived(S, mine));
  assert.equal(S.appts.get(mine).LinkedVisitID, vid);
  assert.equal(S.appts.get(other).Status, 'Scheduled');
  assert.equal(S.appts.get(canc).Status, 'Cancelled');
}
// 1 · the daily no-show sweep never marks someone missed when they had a visit that day
{ const S = fresh(); person(S, '123456782'); person(S, '000000018');
  const came = appt(S, '123456782', yday), missed = appt(S, '000000018', yday), future = appt(S, '000000018', P.addDays(t, 3));
  const v = { VisitID: 'V-1', NationalID: '123456782', VisitDate: yday, Status: 'OK', LinkedApptID: '' }; S.visits.set('V-1', v);
  const w = P.noShowWrites(S); apply(S, { writes: w });
  assert.equal(S.appts.get(came).Status, 'Attended'); assert.equal(S.appts.get(came).LinkedVisitID, 'V-1');
  assert.equal(S.visits.get('V-1').LinkedApptID, came);
  assert.equal(S.appts.get(missed).Status, 'No-show');
  assert.equal(S.appts.get(future).Status, 'Scheduled');
  assert.equal(P.noShowWrites(S).length, 0, 'second run changes nothing');
}
// 5 · voiding an assessment unticks Assessment on its visit; Record works again, and an assessment can be added again
{ const S = fresh(); person(S, '123456782');
  const vid = apply(S, P.addVisit(S, { NationalID: '123456782' }));
  const r = apply(S, P.completeVisit(S, vid, { SessionTypes: ['Assessment', 'Physiotherapy'], assessment: { Action: 'Start casting' } }));
  apply(S, P.voidRow(S, 'assess', r.assessId, 'wrong person'));
  assert.deepEqual(P.asList(S.visits.get(vid).SessionTypes), ['Physiotherapy']);
  apply(S, P.completeVisit(S, vid, { VisitOutcome: P.DEFAULT_LISTS.VisitOutcome[0] }));
  assert.ok(S.visits.get(vid).VisitOutcome);
  assert.throws(() => P.completeVisit(S, vid, { SessionTypes: ['Assessment'] }), /choose the Action/);
  const r2 = apply(S, P.completeVisit(S, vid, { SessionTypes: ['Assessment'], assessment: { Action: 'Start casting' } }));
  assert.ok(r2.assessId && r2.assessId !== r.assessId);
}
// 5 · visits already stuck (voided before this fix: Assessment still ticked, no live assessment) can be recorded again
{ const S = fresh(); person(S, '123456782');
  const vid = apply(S, P.addVisit(S, { NationalID: '123456782' }));
  const r = apply(S, P.completeVisit(S, vid, { SessionTypes: ['Assessment'], assessment: { Action: 'Start casting' } }));
  S.assess.set(r.assessId, Object.assign({}, S.assess.get(r.assessId), { Status: 'Voided' })); // old behaviour: visit left untouched
  apply(S, P.completeVisit(S, vid, { SessionTypes: ['Physiotherapy'] }));
  assert.deepEqual(P.asList(S.visits.get(vid).SessionTypes), ['Physiotherapy']);
}
console.log('review fixes ok');
