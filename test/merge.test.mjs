// v4.3.5: two people on the same record
import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
// only what changed is sent; the order of names inside a limb, and empty against not filled, are not changes
const limb = { Limb: 'Left leg', Level: 'Below knee', Cause: 'Other' }, limbSorted = { Cause: 'Other', Level: 'Below knee', Limb: 'Left leg' };
assert.deepEqual(P.changesOnly({ Phone: '1', Limbs: [limbSorted], Old: 'x' }, { Phone: '2', Limbs: [limb], Notes: '' }), { set: { Phone: '2' }, remove: ['Old'] });
assert.deepEqual(P.changesOnly({ CertificateArchived: true, Notes: 'a' }, { CertificateArchived: false, Notes: '' }).set, { CertificateArchived: false, Notes: '' });
const opened = { Phone: '1', Address: 'a', StaffNames: 'Fadi', Limbs: [limb] }, was = { Phone: '1', Address: 'a', StaffNames: ['Fadi'], Limbs: [limb] };
// not touched here: the other person's value stays, also for lists and limbs
const now = { Phone: '9', Address: 'a', StaffNames: 'Fadi, Saja', Limbs: [limb, { Limb: 'Right leg' }] };
assert.deepEqual(P.mergeEdit(opened, now, was, { ...was, Address: 'b' }, {}), { Phone: '9', Address: 'b', StaffNames: 'Fadi, Saja', Limbs: now.Limbs });
// nobody else changed it: the form is used as it is
assert.deepEqual(P.mergeEdit(opened, opened, was, { ...was, Phone: '' }, {}).Phone, '');
// both made the same change: no question
assert.equal(P.mergeEdit(opened, now, was, { ...was, Phone: '9' }, {}).Phone, '9');
// both changed it: asked once, then kept; asked again if it changes once more; untouched fields still keep the other person's value
const known = {}, mine = { ...was, Phone: '5' };
assert.throws(() => P.mergeEdit(opened, now, was, mine, known), /Phone is now "9" \(you have "5"\)/);
const second = P.mergeEdit(opened, now, was, mine, known); assert.equal(second.Phone, '5'); assert.equal(second.StaffNames, 'Fadi, Saja');
assert.throws(() => P.mergeEdit(opened, { ...now, Phone: '7' }, was, mine, known), /Phone is now "7"/);
// two assessments on one visit: the second is refused, not lost without a word
const S = P.emptyStore(), K = Object.fromEntries(Object.entries(P.COLL).map(([k, c]) => [c, k]));
const apply = r => { r.writes.forEach(([c, id, d]) => S[K[c]].set(id, d)); return r.result; };
const id = apply(P.register(S, { noId: true, FullName: 'T', Phone: '1', Address: 'x', Branch: 'KH' })).NationalID, v = apply(P.addVisit(S, { NationalID: id }));
const assess = () => P.completeVisit(S, v, { SessionTypes: ['Assessment'], assessment: { Action: 'Other' } });
apply(assess()); assert.throws(assess, /already has an assessment/);
const up = P.updateBen(S, id, { Phone: '2' }); assert.deepEqual(up.changes, ['Phone: 1 → 2']);
console.log('merge rules ok');
