import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
const S = P.emptyStore();
const apply = r => { r.writes.forEach(([c,id,d]) => { const k = Object.keys(P.COLL).find(k=>P.COLL[k]===c); S[k].set(id,d); }); return r.result; };
console.log(P.causeFrom('', 'Blast injury'), P.causeFrom('Nerve injury',''), P.causeFrom('', 'قصف جوي على المنزل'), P.causeFrom('', 'car accident'));
console.log(P.dobFromParts('5','3','1990'), P.dobFromParts('','','1990'));
assert.throws(()=>P.dobFromParts('31','2','1990'), /does not exist/);
assert.throws(()=>P.register(S,{NationalID:'123456782',FullName:'A',Phone:'1',Address:'x',Branch:'In the field'}), /governorate/);
const r = apply(P.register(S,{NationalID:'123456782',FullName:'A',Phone:'1',Address:'x',Branch:'In the field',Governorate:'Rafah',arrivedNow:true,
 Limbs:[{Limb:'Right leg',Cause:'Bombing',Level:'Below knee'},{Limb:'Left leg',Cause:'Bombing',Level:'Above knee'}]}));
assert.equal(P.neverAssessed(S).length,1);
// outcome only
apply(P.completeVisit(S,r.visitId,{VisitOutcome:'Continuing with us'}));
assert.equal(S.visits.get(r.visitId).VisitOutcome,'Continuing with us');
// bilateral TT+TF
const c = apply(P.completeVisit(S,r.visitId,{SessionTypes:['Assessment'],assessment:{Action:'Start casting',Diagnosis:'Bilateral, stump healed',Physio:'Fadi'},work:{WorkType:'Temporary prosthesis TT',Limbs:['Right leg','Left leg'],DoneBy:'Wissam',Received:'2 sockets'}}));
assert.equal(c.workIds.length,2);
const wl = P.workList(S,{}); assert.equal(P.donations(wl),1); assert.equal(P.prostheses(wl),2);
assert.equal(wl[0].Phase,'Temporary');
let st = P.statusOne(S,'123456782'); assert.equal(st.CurrentStatus,'Delivered'); assert.equal(st.LatestDiagnosis,'Bilateral, stump healed'); assert.equal(st.CaseNo,1);
apply(P.addClosure(S,{NationalID:'123456782',Reason:'Moved away'}));
st = P.statusOne(S,'123456782'); assert.equal(st.CurrentStatus,'Discharged'); assert.equal(st.CaseNo,1);
console.log(P.casesOf(S,'123456782'));
const rep = P.report(S,{from:'2020-01-01',to:'2030-01-01'});
console.log(rep.sections.find(s=>s.title.startsWith('Device work: donations')).rows);
// referral edit + list
const rid = apply(P.addReferral(S,{NationalID:'123456782',Direction:'Out',Organization:'ICRC'}));
apply(P.updateReferral(S,rid,{Direction:'Out',Organization:'MSF Belgium',Outcome:'Successful'}));
assert.equal(P.referralList(S,{outcome:'Successful'}).length,1);
// old limb with condition
S.bens.set('000000018',{NationalID:'000000018',FullName:'Old',Phone:'1',Address:'x',Branch:'KH',RegDate:'2026-01-01',Limbs:[{Limb:'Right leg',Condition:'Amputation',Level:'Below knee',Cause:'gunshot wound'}]});
console.log(P.limbsOf(S.bens.get('000000018')));
apply(P.updateBen(S,'000000018',{Phone:'2'})); console.log(S.bens.get('000000018').Limbs);
console.log(P.upgradeConfig({lists:{Branch:['KH','ZW'],WorkType:['New prosthesis','Repair']},settings:{}}));
const tom=P.addDays(P.today(),1); const ap=apply(P.addAppointment(S,{NationalID:'000000018',ApptDate:tom,Purpose:'Fitting'}));
apply(P.markCalled(S,ap,true,'me')); console.log(P.callsFor(S,tom)[0].CalledBy);
console.log('ok');
// change an appointment
{ const S2 = S; const tom2 = P.addDays(P.today(), 2);
  const ids = [...S2.appts.keys()]; const id0 = ids[0];
  const moved = P.updateAppointment(S2, id0, { ApptDate: tom2, Purpose: 'Assessment', ApptSlot: 'Morning' }); apply(moved);
  assert.equal(S2.appts.get(id0).ApptDate, tom2); assert.equal(S2.appts.get(id0).CalledAt, ''); assert.equal(S2.appts.get(id0).Purpose, 'Assessment');
  assert.throws(() => P.updateAppointment(S2, id0, { ApptDate: '2020-01-01', Purpose: 'Fitting' }), /past/);
  console.log('appt edit ok'); }
// edit device work
{ const wid = [...S.work.keys()][0]; const before = S.work.get(wid);
  const r = P.updateDeviceWork(S, wid, Object.assign({}, before, { WorkType: 'Definitive prosthesis TF', DoneBy: 'Zainab', Received: 'New socket' })); apply(r);
  const w = S.work.get(wid); assert.equal(w.Phase, 'Definitive'); assert.equal(w.DoneBy, 'Zainab'); assert.ok(r.result.some(x => x.startsWith('WorkType')));
  assert.throws(() => P.updateDeviceWork(S, wid, Object.assign({}, w, { Limb: 'Right arm' })), /not one of/);
  console.log('work edit ok'); }
{ const vid = [...S.visits.keys()][0]; const v = S.visits.get(vid);
  const r = P.updateVisit(S, vid, Object.assign({}, v, { SessionTypes: P.asList(v.SessionTypes), StaffNames: ['Fadi'], VisitOutcome: 'Other' })); apply(r);
  assert.equal(S.visits.get(vid).VisitOutcome, 'Other'); assert.ok(r.result.length);
  const aid = [...S.assess.keys()][0]; const a = S.assess.get(aid);
  apply(P.updateAssessment(S, aid, Object.assign({}, a, { Diagnosis: 'changed' }))); assert.equal(S.assess.get(aid).Diagnosis, 'changed');
  console.log('record edits ok'); }
