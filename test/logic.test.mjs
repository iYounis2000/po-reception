import * as P from '../src/logic.js';
import assert from 'node:assert/strict';
const S = P.emptyStore();
const apply = r => { r.writes.forEach(([c,id,d]) => { const k = Object.keys(P.COLL).find(k=>P.COLL[k]===c); S[k].set(id,d); }); return r.result; };
// valid id
let id = '123456782'; assert.ok(P.validId(id));
assert.throws(()=>P.register(S,{NationalID:'123456789',FullName:'a',Phone:'1',Address:'x',Branch:'KH'}), /check digit/);
const r = apply(P.register(S,{NationalID:id,FullName:'Ahmad Ali',Phone:'0599',Address:'Gaza',Branch:'KH',Gender:'Male',DateOfBirth:'2012-03-01',arrivedNow:true}));
assert.ok(r.visitId);
let tv = P.todayView(S); assert.equal(tv.queue.length,1);
assert.equal(S.visits.get(r.visitId).AgeGroup,'Child');
assert.throws(()=>P.completeVisit(S,r.visitId,{SessionTypes:['Assessment']}), /Action/);
const c = apply(P.completeVisit(S,r.visitId,{SessionTypes:['Assessment','Physiotherapy'],StaffNames:['Fadi','Muhammad'],assessment:{Action:'Start casting',AssessedBy:'Muhammad'},work:{WorkType:'Repair prosthesis',Components:['Liner']}}));
assert.ok(c.assessId && c.workId); assert.equal(c.department,'Both');
assert.equal(S.visits.get(r.visitId).StaffInvolved,'Physio, P&O technician');
tv = P.todayView(S); assert.equal(tv.done.length,1); assert.equal(tv.queue.length,0);
// second arrival same day reuses
assert.equal(apply(P.addVisit(S,{NationalID:id})), r.visitId);
const st = P.statusOne(S,id); assert.equal(st.CurrentStatus,'Casting–Fitting');
// temp id
const t = apply(P.register(S,{noId:true,FullName:'محمد أحمد',Phone:'0598',Address:'x',Branch:'ZW'}));
assert.ok(P.isTempId(t.NationalID));
assert.equal(P.search(S,'احمد').length,1);
const nid = apply(P.correctId(S,t.NationalID,'000000018'));
assert.equal(P.search(S,'احمد')[0].NationalID,'000000018');
// appointment for tomorrow
const tom = P.addDays(P.today(),1);
apply(P.addAppointment(S,{NationalID:id,ApptDate:tom,Purpose:'Fitting'}));
// dob change refreshes rows
const up = P.updateBen(S,id,{DateOfBirth:'1990-01-01'}); apply(up);
assert.equal(S.visits.get(r.visitId).AgeGroup,'Adult');
// void
apply(P.voidRow(S,'visits',r.visitId,'test'));
assert.equal(S.assess.get(c.assessId).Status,'Voided');
const rep = P.report(S,{from:'2026-01-01',to:'2030-01-01'});
console.log(rep.sections.slice(0,3).map(s=>JSON.stringify(s)).join('\n'));
console.log('OK');
