import assert from "node:assert/strict";
import { test } from "node:test";
import { converse, type ConversationState, type PendingConversation } from "../lib/conversation";
import { interpret } from "../lib/voice";
const now = new Date("2026-11-27T16:00:00Z");
const turn = (text:string, pending:PendingConversation|null = null, state:ConversationState = {}) => converse(text,pending,state,now);
const sample = "Sharma se 100 cement bags aane the, 92 aaye aur 3 damaged hain";
const draft = { supplier:"Sharma",expected:100,received:92,damaged:3 };
test("expense questions distinguish a date from the lifetime ledger",()=>{
  const state={wages:[{worker:"A",amount:200,paid:200,date:"2026-11-27"},{worker:"B",amount:300,paid:300,date:"2026-11-25"}]};
  assert.match(turn("What are the total expenses?",null,state).reply,/₹500/);
  assert.match(turn("Aaj ka total kharch?",null,state).reply,/₹200/);
  assert.match(turn("Total expenses for 2026-11-25?",null,state).reply,/₹300/);
});
test("usable cement stock subtracts damage and confirmed consumption",()=>{
  const state={deliveries:[{material:"Cement",unit:"bags",received:95,damaged:3}],consumptions:[{id:"1",material:"Cement",unit:"bags",quantity:4,date:"2026-11-27",note:""}]};
  for(const query of ["How much cement do we have?","Kitna cement baaki hai?","सीमेंट कितना बचा है?"]){
    const result=turn(query,null,state);
    assert.match(result.reply,/88 bags/);
    assert.equal(result.pending,null);
  }
});
test("reply language follows the selected preference independently of transcript language",()=>{
  assert.match(converse(sample,null,{},now,"en").reply,/Save this/);
  assert.match(converse(sample,null,{},now,"hi").reply,/सेव/);
  assert.match(converse(sample,null,{},now,"hinglish").reply,/Save kar doon/);
});
for (const text of [sample,sample.replace(",",""),"Expected one hundred cement bags from Sharma, received ninety two and three were damaged"]) {
  test(text,()=>assert.deepEqual(interpret(text,null),{kind:"delivery",draft}));
}
test("Hindi transcript and spoken correction",()=>{
  const hindi = {...draft,supplier:"शर्मा"};
  assert.deepEqual(interpret("शर्मा से सौ सीमेंट बैग आने थे, बानवे आए और तीन खराब हैं",null),{kind:"delivery",draft:hindi});
  assert.deepEqual(interpret("नहीं, ९२ नहीं, पचानवे बैग आए हैं",hindi),{kind:"delivery",draft:{...hindi,received:95}});
});
test("draft, correction, explicit confirmation with original stable ID",()=>{
  const first = turn(sample);
  assert.equal(first.pending?.ready,true);
  assert.equal(first.commands.length,0);
  const edit = turn("Nahi, 92 nahi, 95 bags aaye hain",first.pending);
  assert.equal(edit.pending?.commands[0].received,95);
  const [saved] = turn("Haan, save kar do",edit.pending).commands;
  assert.equal(saved.id,first.pending?.commands[0].id);
  assert.equal(saved.material,"Cement");
});
test("collects missing delivery fields across turns",()=>{
  let result=turn("Sharma se 100 cement bags aane the");
  assert.equal(result.pending?.ready,false);
  assert.equal(turn("save",result.pending).commands.length,0);
  result=turn("95",result.pending);
  assert.equal(result.pending?.ready,true);
  assert.equal(result.pending?.commands[0].received,95);
});
test("dictated delivery corrections keep the same draft until confirmation",()=>{
  const first = turn(sample).pending!;
  for (const transcript of ["Nahi, 92 nahi, 95 bags aaye hain.", "नहीं, ९२ नहीं, ९५ बैग्स आये हैं।", "92 nahi 95 bags"]) {
    const edit = turn(transcript,first);
    assert.deepEqual(edit.commands,[]);
    assert.deepEqual(edit.pending?.commands,[{...first.commands[0],received:95}]);
  }
  assert.deepEqual(turn("92 nahi", first).pending?.commands,first.commands);
});
test("rejects impossible delivery counts and supports cancellation",()=>{
  const invalid=turn("Sharma se 100 bags aane the, 1 aaye aur 3 damaged hain");
  assert.equal(turn("confirm",invalid.pending).commands.length,0);
  assert.equal(turn("cancel",invalid.pending).pending,null);
});
test("asks before creating a reminder and rescheduling the same record",()=>{
  const orig=turn("Monday subah 10 baje supplier ko call karna yaad dilana");
  const cmd=turn("yes",orig.pending).commands[0];
  assert.equal(cmd.dueAt,"2026-11-30T04:30:00.000Z");
  const reminder={id:cmd.id,title:String(cmd.title),dueAt:String(cmd.dueAt)};
  const edit=turn("Monday ki jagah Tuesday subah 11 baje kar do",null,{reminders:[reminder]});
  assert.deepEqual(edit.commands,[]);
  const updated=turn("confirm",edit.pending).commands[0];
  assert.equal(updated.id,cmd.id);
  assert.equal(updated.dueAt,"2026-12-01T05:30:00.000Z");
  assert.equal(updated.kind,"reschedule");
});
test("records wage draft and answers balances using persisted state",()=>{
  const result=turn("Ramesh ki total majdoori 4200 rupaye hai aur 2000 de diye hain");
  const wage=turn("हाँ",result.pending).commands[0];
  assert.equal(wage.amount,4200); assert.equal(wage.paid,2000);
  assert.match(turn("Ramesh ko kitne paise dene baaki hain?",null,{wages:[{worker:"Ramesh",amount:4200,paid:2000}]}).reply,/2,?200/);
});
test("captures attendance and wage payment as two proposals",()=>{
  const result=turn("Mark Ramesh present and paid Ramesh 500 rupees");
  assert.equal(result.commands.length,0);
  assert.deepEqual(turn("confirm",result.pending).commands.map(c=>c.kind),["attendance","payment"]);
});
test("groups related Hinglish entries and resolves the shared worker",()=>{
  const result=turn("Ramesh aaj present hai aur usko 500 rupaye de diye");
  const commands=turn("haan",result.pending).commands;
  assert.deepEqual(commands.map(c=>[c.kind,c.worker]),[["attendance","Ramesh"],["payment","Ramesh"]]);
});
test("groups delivery with its supplier reminder",()=>{
  const result=turn(sample+" aur Monday subah 10 baje supplier ko call karna yaad dilana");
  const commands=turn("haan",result.pending).commands;
  assert.deepEqual(commands.map(c=>c.kind),["delivery","reminder"]);
  assert.equal(commands[1].entity,"Sharma");
});
test("handles consumption, expenses, daily expenditure and unknown speech",()=>{
  const usage=turn("used 4 cement bags");
  assert.equal(turn("save",usage.pending).commands[0].quantity,4);
  const exp=turn("Spent 300 rupees on transport");
  assert.equal(turn("confirm",exp.pending).commands[0].amount,300);
  assert.match(turn("What was today's total expense?",null,{wages:[{worker:"Ramesh",amount:500,paid:100,date:"2026-11-27"}]}).reply,/100/);
  assert.equal(turn("hello").pending,null);
});
