// Imported people (old sheets) not seen since the import get no "over 30 days" flag; a new visit after the import brings the flag rule back.
import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
const S = P.emptyStore();
const t = P.today(), old = P.addDays(t, -200), importAt = P.addDays(t, -60) + 'T10:00:00.000Z';
const ben = (id, extra) => S.bens.set(id, Object.assign({ NationalID: id, FullName: 'x ' + id, Branch: 'KH', RegDate: old, CreatedAt: importAt }, extra));
const visit = (id, d) => S.visits.set('V-' + id + d, { VisitID: 'V-' + id + d, NationalID: id, VisitDate: d, Branch: 'KH', SessionTypes: 'Post-prosthetic training', Status: 'OK', CreatedAt: d + 'T08:00:00Z' });
ben('123456782', { Imported: 'General(in) row 2' }); visit('123456782', old);
ben('000000018', { Imported: 'General(in) row 3' }); visit('000000018', old); visit('000000018', P.addDays(t, -40)); // seen after the import
ben('000000026'); visit('000000026', old); // registered in the app
const st = id => P.statusOne(S, id);
assert.equal(st('123456782').Active, 'Yes'); assert.equal(st('123456782').Flag, '');
assert.equal(st('000000018').Flag, 'Over 30 days');
assert.equal(st('000000026').Flag, 'Over 30 days');
console.log('import flag OK');
