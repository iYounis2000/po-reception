// v4.3.8: visit and assessment IDs, corrected branches, and rows saved by older versions
import * as P from '../src/logic.js'; import { readRow, extras } from '../src/rows.js';
import assert from 'node:assert/strict';
const ids = new Set(); for (let i = 0; i < 100000; i++) { const id = P.dayId('V', '2026-12-19', String(400000000 + i)); assert.match(id, /^V-261219-[2-9A-HJ-NP-Z]{8}$/); ids.add(id); } assert.equal(ids.size, 100000);
const K = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k])), t = P.today(), S = P.emptyStore(); S.cfg = P.defaultConfig();
const apply = r => { r.writes.forEach(([c, i, d]) => S[K[c]].set(i, d)); return r.result; };
const tile = (b, n) => P.dashboard(S, { from: t, to: t, branch: b }).tiles.find(x => x[0] === n)[1];
const id = apply(P.register(S, { noId: true, FullName: 'T', Phone: '1', Address: 'x', Branch: 'KH' })).NationalID;
// moved: still new at KH. Wrong branch at registration, corrected: new at ZW
apply(P.updateBen(S, id, { Branch: 'ZW', RegBranch: 'KH' })); assert.equal(tile('KH', 'New beneficiaries'), 1);
apply(P.updateBen(S, id, { Branch: 'ZW', RegBranch: 'ZW' })); assert.deepEqual([tile('KH', 'New beneficiaries'), tile('ZW', 'New beneficiaries')], [0, 1]);
assert.throws(() => P.updateBen(S, id, { RegBranch: 'Nowhere' }), /not in the lists/);
// a referral and a discharge at the wrong branch can be corrected; an edit without a branch keeps it
const r = apply(P.addReferral(S, { NationalID: id, Direction: 'Out', Organization: 'X', Branch: 'KH' })), c = apply(P.addClosure(S, { NationalID: id, Reason: 'Other', Branch: 'KH' }));
apply(P.updateReferral(S, r, { ...S.refs.get(r), Branch: undefined, Notes: 'n' })); assert.equal(S.refs.get(r).Branch, 'KH');
apply(P.updateReferral(S, r, { ...S.refs.get(r), Branch: 'ZW' })); apply(P.updateClosure(S, c, { ...S.closures.get(c), Branch: 'ZW' })); assert.deepEqual([tile('ZW', 'Referrals made'), tile('ZW', 'Discharged')], [1, 1]);
// check in while a visit is open at another branch: both count there
apply(P.addVisit(S, { NationalID: id, Branch: 'KH' })); const a = apply(P.addAppointment(S, { NationalID: id, ApptDate: t, Purpose: 'Fitting', Branch: 'ZW' })); apply(P.arrived(S, a)); assert.equal(S.appts.get(a).Branch, 'KH');
// rows saved by older versions read the same as before, also voided ones
const plainRow = { VisitID: 'V-1', SessionTypes: 'Fitting', Notes: 'a | Voided: x', Status: 'Voided' }; assert.deepEqual(readRow(S, 'visits', 'V-1', { ...plainRow, _u: 1, _by: 'x' }), plainRow);
const v = readRow(S, 'visits', 'V-2', { SessionTypes: '', Status: 'OK', _add: { SessionTypes: { Fitting: true } } }); assert.equal(v.SessionTypes, 'Fitting'); assert.equal(v.Department, 'P&O');
const voided = extras('visits', 'V-2', v, { ...v, Status: 'Voided', Notes: 'Voided: x' }, { Status: 'Voided' }, () => 'DEL'); assert.deepEqual(voided._void, { v: true });
assert.equal(readRow(S, 'visits', 'V-2', { ...v, Status: 'Voided', _void: { v: true } }).Status, 'Voided');
// nothing extra is saved for the other tables
assert.deepEqual(extras('refs', 'R-1', undefined, { Notes: 'x' }, {}, () => 'DEL'), {});
console.log('offline rules ok');
