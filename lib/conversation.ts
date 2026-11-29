import { expenditure, newRecordId as id, siteDay, stockRows, workerBalance, type OperationalState } from "./operations";
import { interpret, normalizeNumbers, weekdays } from "./voice";

export type ConversationCommand = {
  kind:string; id:string; supplier?:string; material?:string; unit?:string; date?:string;
  expected?:number; received?:number; damaged?:number; worker?:string; amount?:number; paid?:number;
  status?:string; title?:string; dueAt?:string; requestId?:string; quantity?:number;
  category?:string; description?:string; entity?:string;
};
type Language = "en"|"hi"|"hinglish";
export type PendingConversation = { commands:ConversationCommand[]; ready:boolean; language:Language; missing?:keyof ConversationCommand };
export type ConversationState = Partial<Pick<OperationalState,"wages"|"attendance"|"payments"|"expenses"|"workers"|"deliveries"|"consumptions">> & {
  reminders?:{id:string;title:string;dueAt:string;status?:string;completed?:boolean}[];
};
type Turn = {reply:string;pending:PendingConversation|null;commands:ConversationCommand[]};
const words = (lang:Language,en:string,hi:string,hinglish:string) => lang==="hi"?hi:lang==="hinglish"?hinglish:en;
const cash = (n:number) => "₹"+n.toLocaleString("en-IN");
const time = (s:string) => new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(new Date(s))+" IST";
const confirm = /^(?:(?:yes|haan|han|हाँ|हां)\s*)?(?:please\s+)?(?:save(?: it| this| delivery| kar do)?|confirm(?: it)?|सेव कर दो|सहेज लो)$|^(?:yes|haan|han|हाँ|हां)$/iu;
const cancel = /^(?:cancel(?: it| draft)?|discard(?: it)?|never mind|rehne do|mat (?:karo|save karo)|save mat karo|रहने दो|रद्द(?: करो)?|सेव मत करो|don't save)$/iu;
const materials = [["Cement","cement|सीमेंट"],["Steel","steel|sariya|सरिया|स्टील"],["Sand","sand|ret|रेत"],["Bricks","bricks?|eent|ईंट(?:ें)?|ईंटों"],["Aggregate","aggregate|gitti|गिट्टी"]];
const units = [["bags","bags?|bori|boriyan|बैग|बोरी|बोरियां|बोरियाँ"],["kg","kg|kilograms?|kilo|किलो"],["tonnes","tonnes?|tons?|टन"],["pieces","pieces?|pcs|नग"],["loads","loads?|truckloads?|ट्रक"]];
const lookup = (s:string, list:string[][]) => list.find(([,pattern])=>new RegExp("(?<![\\p{L}\\p{M}])(?:"+pattern+")(?![\\p{L}\\p{M}])","iu").test(s))?.[0];
const newCommand = (kind:string,date:string):ConversationCommand => ({kind,id:id(),date});
const nums = (s:string) => (s.match(/\d+(?:\.\d+)?/gu)??[]).map(Number);
const baseName = /[\p{L}\p{M}][\p{L}\p{M}'-]*/u.source;

function dayOfEntry(text:string,now:Date) {
  const explicit=text.match(/\b\d{4}-\d{2}-\d{2}\b/u)?.[0];
  if (explicit) return explicit;
  return siteDay(new Date(now.getTime()-(/yesterday|beete kal|बीते कल|कल|kal\b/iu.test(text)?86400000:0)));
}
function workerName(text:string,state:ConversationState) {
  const names=[...(state.workers??[]),...(state.wages??[]),...(state.attendance??[])].map(row=>row.worker);
  const known=names.sort((a,b)=>b.length-a.length).find(n=>text.toLowerCase().includes(n.toLowerCase()));
  if(known) return known;
  return text.match(new RegExp("("+baseName+")\\s+(?:ki|ka|ko|ne|की|का|को|ने|की|is|was|present|absent|half.day|earned|owes|has|आज|aaj)","iu"))?.[1]
    ??text.match(new RegExp("(?:paid|pay|mark|for|to)\\s+("+baseName+")","iu"))?.[1]
    ??text.match(new RegExp("^("+baseName+")[’']s\\s+","iu"))?.[1];
}
function describe(c:ConversationCommand,lang:Language) {
  if(c.kind==="delivery") {
    const missing=Math.max(0,(c.expected??0)-(c.received??0)), usable=(c.received??0)-(c.damaged??0);
    return words(lang,
      c.supplier+" · "+c.material+" · "+c.expected+" "+c.unit+" expected, "+c.received+" received, "+c.damaged+" damaged. "+missing+" missing, "+usable+" usable.",
      c.supplier+" · "+c.material+" · अपेक्षित "+c.expected+", मिले "+c.received+", खराब "+c.damaged+"। कम "+missing+", उपयोग योग्य "+usable+"।",
      c.supplier+" · "+c.material+" · "+c.expected+" "+c.unit+" aane the, "+c.received+" aaye, "+c.damaged+" kharab. "+missing+" kam, "+usable+" istemaal ke liye.");
  }
  if(c.kind==="reminder"||c.kind==="reschedule") return (c.title??"Reminder")+" · "+time(c.dueAt!);
  if(c.kind==="wage") return c.worker+" · "+words(lang,"Earned","मजदूरी","Majdoori")+" "+cash(c.amount!)+", "+words(lang,"paid","भुगतान","diye")+" "+cash(c.paid!)+", "+words(lang,"balance","बाकी","baaki")+" "+cash(c.amount!-c.paid!);
  if(c.kind==="consumption") return words(lang,"Used","इस्तेमाल","Istemaal")+" "+c.quantity+" "+c.unit+" · "+c.material;
  if(c.kind==="attendance") return c.worker+" · "+words(lang,"Attendance","हाजिरी","Haaziri")+" · "+c.status;
  return (c.worker??c.description??"")+" · "+words(lang,"Payment","राशि","Rakam")+" "+cash(c.amount!);
}
const prompts:Partial<Record<keyof ConversationCommand,[string,string,string]>>={
  supplier:["Who supplied the delivery?","आपूर्तिकर्ता का नाम क्या है?","Supplier ka naam kya hai?"],
  expected:["How many were expected?","कितने आने थे?","Kitne aane the?"],
  received:["How many arrived?","कितने आए?","Kitne aaye?"],
  material:["Which material was delivered?","कौन सी सामग्री आई?","Kaunsa material aaya?"],
  unit:["What unit should I record?","किस इकाई में दर्ज करूँ?","Kaunsi unit mein likhun?"],
  worker:["What is the worker's name?","श्रमिक का नाम क्या है?","Worker ka naam kya hai?"],
  amount:["What was the total amount?","कुल राशि कितनी थी?","Total rakam kitni thi?"],
  paid:["How much has already been paid?","कितने रुपये दे दिए?","Kitne rupaye de diye?"],
};
const required:Record<string,(keyof ConversationCommand)[]>={
  delivery:["received","expected","supplier","material","unit"],wage:["worker","amount","paid"],
  attendance:["worker"],payment:["worker","amount"],consumption:["material","unit","quantity"],expense:["amount"],
};
function proposal(commands:ConversationCommand[],language:Language):Turn {
  const missing=commands.flatMap(c=>(required[c.kind]??[]).filter(k=>c[k]===undefined))[0];
  const bad=commands.find(c=>c.kind==="delivery"&&c.received!==undefined&&(c.damaged??0)>c.received||c.kind==="wage"&&c.amount!==undefined&&(c.paid??0)>c.amount);
  const pending={commands,language,ready:!missing&&!bad,missing};
  if(bad) return {pending,commands:[],reply:words(language,"The counts conflict. Please correct the received, damaged or paid amount.","राशि या मात्रा मेल नहीं खाती। कृपया सही संख्या बताएं।","Rakam ya quantity match nahi karti. Sahi quantity bataiye.")};
  if(missing) return {pending,commands:[],reply:words(language,...(prompts[missing]??["What quantity?","कितनी मात्रा?","Kitni quantity?"]))};
  const summaries=commands.map(c=>describe(c,language)+(c.date?" · "+c.date:"")).join("\n");
  return {pending,commands:[],reply:summaries+"\n"+words(language,"Save this?","इसे सेव करूँ?","Save kar doon?")};
}

function parseDelivery(s:string,date:string,old?:ConversationCommand):ConversationCommand|null {
  const c:ConversationCommand={...(old??newCommand("delivery",date))};
  // Dictation sometimes omits the final verb. Resolve a short replacement
  // only when the rejected count identifies a single field on this draft.
  if (old) {
    const replacement = s.match(/^(?:(?:nahi[n]?|नहीं|नही|no)[\s,.।]*)?(\d+)\s*(?:nahi[n]?|नहीं|नही)[\s,.।]+(\d+)(?:\s+(?:bags?|बैग्स?|बैग|बोरी))?[\s,.।!]*$/iu);
    if (replacement) {
      const matches = (["expected","received","damaged"] as const).filter(key => old[key] === Number(replacement[1]));
      return matches.length === 1 ? {...old,[matches[0]]:Number(replacement[2])} : null;
    }
  }
  const supplier=s.match(/^(.{1,70}?)\s+(?:se|से)\s+/iu)?.[1]??s.match(/\bfrom\s+([\p{L}\p{M}' -]+?)(?=[,.;]|\s+(?:received|expected|and|\d)|$)/iu)?.[1];
  const material=lookup(s,materials),unit=lookup(s,units);
  if(supplier) c.supplier=supplier.trim();
  if(material) c.material=material;
  if(unit) c.unit=unit;
  const stripped=s.replace(/\d+\s+(?:nahi|nahin|नहीं|नही)(?=\s|,|$)/giu," ");
  const labels={expected:"aane (?:the|they)|आने थे|expected|ordered",received:"aaye|aae|mile|आये|आए|आये|मिले|received|delivered|arrived",damaged:"damaged|broken|kharab|toote|खराब|टूटे|क्षतिग्रस्त|डैमेज"};
  let changed=false;
  for(const key of Object.keys(labels) as (keyof typeof labels)[]){
    const label="(?:"+labels[key]+")";
    const before=stripped.match(new RegExp("(\\d+)(?:\\s+(?!and\\b|aur\\b|और|received\\b|expected\\b|damaged\\b|aaye\\b)[\\p{L}\\p{M}]+){0,4}\\s+"+label,"iu"));
    const after=stripped.match(new RegExp(label+"\\s+(\\d+)","iu"));
    // In Hindi the verb follows the quantity. English labels often introduce it.
    const num=/aane|आने|aaye|आए|आये|mile|मिले/iu.test(before?.[0]??"")?before?.[1]:after?.[1]??before?.[1];
    if(num!==undefined){c[key]=Number(num);changed=true;}
  }
  if(!changed&&!supplier&&!/delivery|डिलीवरी|डिलीवर/iu.test(s))return null;
  c.damaged??=0;
  return c;
}

function parseSingle(s:string,state:ConversationState,now:Date):ConversationCommand|null {
  const date=dayOfEntry(s,now), text=s.replace(/\b\d{4}-\d{2}-\d{2}\b/gu,"").trim();
  const raw=interpret(text,null,now);
  if(raw.kind==="reminder")return {kind:"reminder",id:id(),title:raw.title,dueAt:raw.dueAt};
  const worker=workerName(text,state), numbers=nums(text);
  if(/majdoori|mazdoori|majduri|मजदूरी|मज़दूरी|wages?|earned/iu.test(text))
    return {...newCommand("wage",date),worker,amount:numbers[0],paid:numbers[1]};
  if(/present|absent|half[- ]day|haazir|hazir|hajir|aaya tha|हाजिर|उपस्थित|अनुपस्थित|आधा दिन|हाज़िर/iu.test(text))
    return {...newCommand("attendance",date),worker,status:/absent|अनुपस्थित/iu.test(text)?"absent":/half|आधा/iu.test(text)?"half-day":"present"};
  if(/used|consumed|istemal|istemaal|lag gaye|इस्तेमाल|खपत/iu.test(text))
    return {...newCommand("consumption",date),quantity:numbers[0],material:lookup(text,materials),unit:lookup(text,units)};
  if(/spent|expense|kharch|खर्च/iu.test(text))
    return {...newCommand("expense",date),amount:numbers[0],category:/transport|freight|भाड़ा|ढुलाई/iu.test(text)?"Transport":"General",description:text,status:/unpaid|उधार|udhaar/iu.test(text)?"unpaid":"paid"};
  if(/paid|\bpay\b|payment|de diye|diye|दिए|दिये|भुगतान/iu.test(text))
    return {...newCommand("payment",date),worker,amount:numbers[0]};
  if(raw.kind==="delivery")return {...newCommand("delivery",date),...raw.draft,material:lookup(text,materials),unit:lookup(text,units)};
  return parseDelivery(text,date);
}

export function converse(input:string,pending:PendingConversation|null,state:ConversationState={},now=new Date(),preferredLanguage?:Language):Turn {
  const plain=input.trim().replace(/[,.!?।]+$/gu,"").replace(/,/gu," ").replace(/\s+/gu," ");
  const language:Language=preferredLanguage??(/[\u0900-\u097F]/u.test(input)?"hi":/\b(?:se|ko|ki|hai|hain|aaye|subah|yaad|nahi|haan|baaki|kitne|kharch|kar|doon)\b/iu.test(input)?"hinglish":pending?.language??"en");
  const reply=(en:string,hi:string,hinglish:string,retain=pending):Turn=>({reply:words(language,en,hi,hinglish),commands:[],pending:retain});
  if(cancel.test(plain))return reply("Draft cleared.","ड्राफ्ट हटा दिया।","Draft hata diya.",null);
  if(confirm.test(plain)){
    if(!pending)return reply("There is no draft to save.","सेव करने के लिए कोई ड्राफ्ट नहीं है।","Save karne ke liye koi draft nahi hai.");
    if(!pending.ready)return proposal(pending.commands,language);
    return {pending:null,commands:pending.commands,reply:words(language,"Confirmed.","पुष्टि हो गई।","Confirm ho gaya.")};
  }
  const text=normalizeNumbers(input.replace(/(?<=\d),(?=\d{3}\b)/gu,""));
  const date=dayOfEntry(text,now);
  const query=text.replace(/\b\d{4}-\d{2}-\d{2}\b/gu,"");
  if(/(?:total|kul|कुल|kitna|कितना|how much).*(?:expense|spend|spent|kharch|खर्च)|(?:kharch|खर्च|expense).*(?:kitna|कितना|total)/iu.test(query)&&!nums(query).length){
    const dated=/today|yesterday|daily|\baaj\b|\bkal\b|आज|कल|\b\d{4}-\d{2}-\d{2}\b/iu.test(text);
    const total=expenditure({wages:state.wages??[],payments:state.payments??[],expenses:state.expenses??[]},dated?date:undefined);
    return dated?reply("Paid on "+date+": "+cash(total),date+" का खर्च "+cash(total),date+" ka kharch "+cash(total))
      :reply("Total paid across all dates: "+cash(total),"अब तक का कुल खर्च "+cash(total),"Ab tak ka kul kharch "+cash(total));
  }
  const material=lookup(text,materials)??(state.deliveries??[]).map(r=>r.material).find(m=>m&&text.toLowerCase().includes(m.toLowerCase()));
  if(material&&/how (?:much|many)|stock|available|left|kitn[aei]|baaki|bacha|कितन[ाेी]|बचा|बाकी|स्टॉक/iu.test(text)&&!nums(text).length){
    const stock=stockRows({deliveries:state.deliveries??[],consumptions:state.consumptions??[]}).filter(r=>r.material.toLowerCase()===material.toLowerCase());
    const quantity=stock.map(r=>r.quantity+" "+r.unit).join(", ")||"0";
    return reply(material+" available: "+quantity,material+" उपलब्ध: "+quantity,material+" baaki: "+quantity);
  }
  if(/balance|outstanding|owe|baaki|baki|बाकी|बकाया/iu.test(text)){
    const worker=workerName(text,state);
    if(!worker||![...(state.wages??[]),...(state.workers??[]),...(state.attendance??[]),...(state.payments??[])].some(r=>r.worker.toLowerCase()===worker.toLowerCase()))
      return reply("I couldn't find that worker in the ledger.","यह श्रमिक खाते में नहीं मिला।","Yeh worker khaate mein nahi mila.");
    const balance=workerBalance({wages:state.wages??[],payments:state.payments??[],attendance:state.attendance??[]},worker);
    return reply(worker+" is owed "+cash(balance.outstanding),worker+" के "+cash(balance.outstanding)+" बाकी हैं।",worker+" ke "+cash(balance.outstanding)+" baaki hain.");
  }
  const change=text.match(/(?:ki jagah|की जगह|instead (?:of that )?|reschedule(?: .+? to)?|move .+? to)\s+(.+)/iu);
  if(change){
    const day=weekdays.findIndex(d=>new RegExp(d,"iu").test(text.slice(0,change.index)));
    const candidates=(state.reminders??[]).filter(r=>!r.completed&&r.status!=="completed"&&(day<0||new Date(Date.parse(r.dueAt)+330*60000).getUTCDay()===day));
    const prior=pending?.commands.find(c=>c.kind==="reminder");
    const target=prior??(candidates.length===1?candidates[0]:undefined);
    if(!target)return reply("Choose the reminder in Reminders to reschedule it.","रिमाइंडर सूची में सही रिमाइंडर चुनें।","Reminders mein sahi reminder chunein.");
    const updated=interpret("Remind me to follow up "+change[1],null,now);
    if(updated.kind==="reminder")return proposal([{kind:prior?"reminder":"reschedule",id:target.id,title:target.title,dueAt:updated.dueAt,requestId:id()}],language);
    return reply("What day and time should I move it to?","किस दिन और कितने बजे करूँ?","Kis din aur kitne baje karoon?");
  }
  if(/-\s*\d|\bminus\b|नकारात्मक/iu.test(text))return reply("Please enter a non-negative quantity.","कृपया धनात्मक संख्या या शून्य बताएं।","Zero ya usse badi quantity bataiye.");
  if(pending){
    const index=pending.commands.findIndex(c=>pending.missing&&c[pending.missing]===undefined);
    const ix=index>=0?index:pending.commands.length-1, prior=pending.commands[ix];
    let edited:ConversationCommand|null=null;
    if(prior?.kind==="delivery")edited=parseDelivery(text,date,prior);
    if(!edited&&pending.missing){
      const field=pending.missing;
      if(["received","expected","quantity","amount","paid"].includes(field)&&nums(text).length===1)edited={...prior,[field]:nums(text)[0]};
      if(["worker","supplier","material","unit"].includes(field)&&/^[\p{L}\p{M}' -]{1,60}$/u.test(plain))edited={...prior,[field]:field==="material"?lookup(text,materials)??plain:field==="unit"?lookup(text,units)??plain:plain};
    }
    if(!edited&&prior?.kind==="wage"&&nums(text).length===1&&/paid|diye|दिए|total|earned|कुल/iu.test(text))edited={...prior,[/paid|diye|दिए/iu.test(text)?"paid":"amount"]:nums(text)[0]};
    if(edited)return proposal(pending.commands.map((c,i)=>i===ix?edited!:c),language);
    return reply("Please correct, confirm or cancel the current draft.","ड्राफ्ट सुधारें, पुष्टि करें या रद्द करें।","Draft sudhaarein, confirm karein ya cancel karein.");
  }
  const nextIntent = "(?:mark|paid|pay|spent|used|remind|usko|usse|उसे|उसको|दर्ज|खर्च|"+weekdays.join("|")+")(?=\\s|$)";
  const parts=text.split(new RegExp("\\s+(?:and then|then|phir|फिर|and|aur|और)\\s+(?="+nextIntent+")","iu"));
  const commands=parts.map(part=>parseSingle(part,state,now));
  for(let i=1;i<commands.length;i++){
    const c=commands[i], prior=commands[i-1];
    if(c?.kind==="payment"&&prior?.worker&&/^(?:usko|usse|उसे|उसको)\s/iu.test(parts[i])) c.worker=prior.worker;
    if(c?.kind==="reminder"&&prior?.supplier&&/supplier|सप्लायर|आपूर्तिकर्ता/iu.test(c.title??"")) c.entity=prior.supplier;
  }
  if(commands.length&&commands.every(c=>c!==null))return proposal(commands as ConversationCommand[],language);
  return reply("Please describe a delivery, wage, payment, expense, attendance, material use or reminder.","डिलीवरी, मजदूरी, भुगतान, खर्च, हाजिरी, खपत या रिमाइंडर बताएं।","Delivery, majdoori, payment, kharch, haaziri, material ka istemaal ya reminder bataiye.");
}
