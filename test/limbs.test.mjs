import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
const S = P.emptyStore();
const apply = r => { r.writes.forEach(([c,id,d]) => { const k = Object.keys(P.COLL).find(k=>P.COLL[k]===c); S[k].set(id,d); }); return r.result; };
// bilateral: right above knee + left below knee
const id = '123456782';
const reg = apply(P.register(S,{NationalID:id,FullName:'Bilateral Test',Phone:'1',Address:'x',Branch:'KH',arrivedNow:true,
  Limbs:[{Limb:'Right leg',Level:'Above knee',Cause:'Blast',AmputationDate:'2025-01-02'},{Limb:'Left leg',Level:'Below knee',Cause:'Blast',AmputationDate:'2025-01-02'}]}));
let b = S.bens.get(id);
assert.equal(b.Limbs.length, 2); assert.equal(b.Limbs[0].Condition, 'Amputation');
assert.equal(b.LimbSummary, 'Right leg: Above knee; Left leg: Below knee');
assert.equal(P.limbGroup(b.Limbs), 'Both legs');
assert.ok(!P.missingFields(b).includes('Limbs'));
// wrong level for an arm, duplicate limb
assert.throws(()=>P.updateBen(S,id,{Limbs:[{Limb:'Right arm',Level:'Below knee'}]}), /not an arm level/);
assert.throws(()=>P.updateBen(S,id,{Limbs:[{Limb:'Right leg'},{Limb:'Right leg'}]}), /twice/);
// device work must say which limb; a pair = two rows
assert.throws(()=>P.addDeviceWork(S,{NationalID:id,WorkType:'New prosthesis',Phase:'Temporary'}), /which limb/);
const w = P.addDeviceWork(S,{NationalID:id,WorkType:'New prosthesis',Phase:'Temporary',Limbs:['Right leg','Left leg']});
assert.equal(w.writes.length, 2); apply(w);
assert.deepEqual(w.writes.map(x=>x[2].LimbLevel), ['Above knee','Below knee']);
// assessment with surgery on the left leg changes only that limb's level
const c = apply(P.completeVisit(S, reg.visitId, {SessionTypes:['Assessment'], assessment:{Action:'Start casting', SurgerySinceLast:'Yes', SurgeryType:'Re-amputation', SurgeryLimbs:['Left leg'],
  LimbLevels:[{Limb:'Right leg',Level:'Above knee'},{Limb:'Left leg',Level:'Knee disarticulation'}]}}));
const a = S.assess.get(c.assessId); assert.equal(a.SurgeryLimbs, 'Left leg');
const now = P.limbsOn(S, S.bens.get(id));
assert.equal(now[1].LevelNow, 'Knee disarticulation'); assert.equal(now[1].Level, 'Below knee'); assert.equal(now[0].LevelChangedOn, '');
// report: prostheses and people are counted apart
const rep = P.report(S,{from:'2020-01-01',to:'2030-01-01'});
const sec = rep.sections.find(s=>s.title==='Prostheses and people');
assert.equal(sec.rows[0][1], 2); assert.equal(sec.rows[1][1], 1); assert.equal(sec.rows[2][1], 1);
// old one-side record is read as limbs, and becomes limbs on edit
S.bens.set('000000018', {NationalID:'000000018',FullName:'Old',Phone:'1',Address:'x',Branch:'KH',RegDate:'2026-01-01',AmputationLevel:'Below knee',Side:'Both',Cause:'War'});
assert.equal(P.limbsOf(S.bens.get('000000018')).length, 2);
apply(P.updateBen(S,'000000018',{Phone:'2'}));
const ob = S.bens.get('000000018'); assert.equal(ob.Limbs.length, 2); assert.equal(ob.Side, undefined);
assert.equal(P.exportRows(S,'limbs').length, 4);
console.log('limbs OK');
