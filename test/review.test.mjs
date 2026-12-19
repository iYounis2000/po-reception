// v4.3.6: report filters, former staff and other old list values, commas, future dates, search
import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
const S = P.emptyStore(), K = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k])), t = P.today();
S.cfg = P.defaultConfig();
const apply = r => { r.writes.forEach(([c, id, d]) => S[K[c]].set(id, d)); return r.result; };
const person = (n, Branch, Gender) => { const id = apply(P.register(S, { noId: true, FullName: n, Phone: '1', Address: 'x', Branch })).NationalID; apply(P.updateBen(S, id, { Gender, DateOfBirth: '1990-01-01' })); return id; };
const a = person('Sami A', 'KH', 'Male'), b = person('Sami B', 'ZW', 'Female');
const sec = (f, title) => Object.fromEntries(P.report(S, { from: P.addDays(t, -40), to: t, ...f }).sections.find(s => s.title === title).rows);

// referrals, discharges, appointments and first prostheses follow the branch (and gender) filter
for (const id of [a, b, b]) apply(P.addReferral(S, { NationalID: id, Direction: 'Out', Organization: 'ICRC' }));
apply(P.addAppointment(S, { NationalID: a, ApptDate: t, Purpose: 'Fitting' })); S.appts.forEach(x => { x.Status = 'No-show'; });
for (const id of [a, b]) { const v = apply(P.addVisit(S, { NationalID: id })); apply(P.completeVisit(S, v, { SessionTypes: ['Assessment'], StaffNames: ['Fadi', 'Saja'], assessment: { Action: 'Start casting', Physio: 'Fadi', AssessedBy: 'Hiba' } })); apply(P.addDeviceWork(S, { NationalID: id, WorkType: 'Temporary prosthesis TT', DoneBy: 'Wissam' })); }
for (const id of [a, b]) apply(P.addClosure(S, { NationalID: id, Reason: 'Moved away' }));
for (const [f, refs, one] of [[{}, 3, 2], [{ branch: 'KH' }, 1, 1], [{ branch: 'ZW' }, 2, 1], [{ gender: 'Female' }, 2, 1], [{ branch: 'KH', gender: 'Female' }, undefined, undefined]]) {
  assert.equal(sec(f, 'Referrals made').Out, refs); assert.equal(sec(f, 'Referral outcomes').Pending, refs); assert.equal(sec(f, 'Discharges by reason')['Moved away'], one);
  assert.equal(sec(f, 'Follow-up & waiting')['First prostheses delivered in period (with an assessment before)'], one || 0);
}
assert.equal(sec({ gender: 'Female' }, 'Appointments').Attended, 0); assert.equal(sec({ gender: 'Male' }, 'Appointments').Attended, 1);

// taken off the lists: old rows can still be edited; new rows cannot use them
const v = [...S.visits.values()].find(x => x.NationalID === a), as = [...S.assess.values()].find(x => x.NationalID === a), w = [...S.work.values()].find(x => x.NationalID === a);
S.cfg.staff = S.cfg.staff.filter(s => !['Fadi', 'Hiba', 'Wissam'].includes(s.name)); S.cfg.lists.Donor = ['GFFO']; S.cfg.lists.Branch = ['ZW']; S.cfg.lists.SessionTypes = ['Fitting'];
apply(P.updateVisit(S, v.VisitID, { ...v, StaffNames: ['Fadi', 'Saja'], Notes: 'n' })); assert.equal(S.visits.get(v.VisitID).Notes, 'n'); assert.equal(S.visits.get(v.VisitID).StaffInvolved, 'Physio');
apply(P.updateAssessment(S, as.AssessID, { ...as, Notes: 'n' })); apply(P.updateDeviceWork(S, w.WorkID, { ...w, Notes: 'n' })); apply(P.updateBen(S, a, { Phone: '2' }));
apply(P.completeVisit(S, v.VisitID, { SessionTypes: ['Fitting'], Donor: v.Donor, work: { WorkType: 'Repair prosthesis' } })); assert.equal(S.visits.get(v.VisitID).SessionTypes, 'Assessment, Fitting');
assert.throws(() => P.addDeviceWork(S, { NationalID: a, WorkType: 'Repair prosthesis', DoneBy: 'Wissam' }), /not in the lists/);
assert.throws(() => P.updateVisit(S, v.VisitID, { ...v, StaffNames: ['Wissam'] }), /not in the lists/);
// roles ticked on a visit stay when the visit is edited; the role of someone taken off goes
S.cfg = P.defaultConfig(); const vb = [...S.visits.values()].find(x => x.NationalID === b);
apply(P.completeVisit(S, vb.VisitID, { SessionTypes: ['Fitting'], StaffInvolved: ['MHPSS'] })); const edit = x => apply(P.updateVisit(S, vb.VisitID, { ...S.visits.get(vb.VisitID), StaffInvolved: undefined, ...x }));
edit({ Notes: 'n' }); assert.equal(S.visits.get(vb.VisitID).StaffInvolved, 'Physio, MHPSS'); edit({ StaffNames: ['Zainab'] }); assert.equal(S.visits.get(vb.VisitID).StaffInvolved, 'MHPSS, P&O technician');

// commas: fine in a list with one value per row, counted as one; refused where a row holds several
S.cfg.lists.ClosureReason.push('Moved, no address'); apply(P.addClosure(S, { NationalID: b, Reason: 'Moved, no address' })); assert.equal(sec({}, 'Discharges by reason')['Moved, no address'], 1);
assert.throws(() => P.noCommas('Components', ['Foot, left']), /comma/); P.noCommas('ClosureReason', ['a, b']);
// no future dates
const soon = P.addDays(t, 1);
assert.throws(() => P.addClosure(S, { NationalID: a, Reason: 'Other', ClosureDate: soon }), /future/); assert.throws(() => P.addDocument(S, { NationalID: a, DocType: 'ID', FileURL: 'x', DocDate: soon }), /future/);
// search finds everyone
for (let i = 0; i < 40; i++) apply(P.register(S, { noId: true, FullName: 'Sami ' + i, Phone: '1', Address: 'x', Branch: 'KH' })); assert.equal(P.search(S, 'sami').length, 42);
console.log('review rules ok');
