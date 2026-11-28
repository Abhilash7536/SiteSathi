import { createHash } from 'node:crypto';

import { applyExtra, emptyOperations, parseExtra, siteDay, type ExtraOperation, type ExtraState } from './operations';

type Delivery = { reference?:string; id: string; supplier: string; expected: number; received: number; damaged: number; material: string; unit: string; date: string; notes: string; usable: number; excess: number; missing: number };
type Reminder = { id: string; title: string; dueAt: string; description: string; entity: string; completed: boolean; createdAt?: string; overdue?: boolean };
type Wage = { id: string; worker: string; amount: number; paid: number; date: string };
type Operation = ExtraOperation
  | { kind: 'batch'; row: {id:string}; commands: Operation[] }
  | { kind: 'seedDemo' | 'resetDemo'; row: { id: string } }
  | { kind: 'complete'; row: { id: string }; requestId?: string }
  | { kind: 'delivery'; row: Omit<Delivery, 'date'> & { date?: string } }
  | { kind: 'reminder'; row: Reminder }
  | { kind: 'wage'; row: Omit<Wage, 'date'> & { date?: string } }
  | { kind: 'reschedule'; row: Pick<Reminder, 'id' | 'dueAt'>; requestId?: string };

export type SiteState = ExtraState & { activity: {id: string; kind: string; at: string; recordId: string; username?: string}[]; deliveries: Delivery[]; reminders: Reminder[]; wages: Wage[] };
export type Ledger = SiteState & { receipts: Record<string, string> };
export const emptyLedger = (): Ledger => ({ ...emptyOperations(), activity: [], deliveries: [], reminders: [], wages: [], receipts: {} });
export class SiteError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

function uuid(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value))
    throw new SiteError(400, 'Use a valid record ID.');
  return value.toLowerCase();
}
function label(value: unknown, field: string) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 160 || /[\u0000-\u001f]/.test(value))
    throw new SiteError(400, `Enter a ${field} of 1 to 160 characters.`);
  return value.trim();
}
function quantity(value: unknown, field: string, money = false) {
  const scale = money ? 100 : 1;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1_000_000_000
      || Math.round(value * scale) / scale !== value)
    throw new SiteError(400, `Enter a valid ${field}.`);
  return value;
}
function optional(value: unknown, field: string) {
  return value === undefined || value === '' ? '' : label(value, field);
}
function day(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) throw new SiteError(400, 'Choose a valid date.');
  datetime(value + 'T00:00:00Z');
  return value;
}
function datetime(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    || !Number.isFinite(Date.parse(value)) || !Number.isFinite(Date.parse(value.slice(0,10) + 'T00:00:00Z'))
    || new Date(value.slice(0,10) + 'T00:00:00Z').toISOString().slice(0,10) !== value.slice(0,10))
    throw new SiteError(400, 'Choose a valid reminder date and time.');
  return new Date(value).toISOString();
}
export function parseOperation(input: unknown): Operation {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SiteError(400, 'Expected a record.');
  const data = input as Record<string, unknown>;
  const id = uuid(data.id);
  switch (data.kind) {
    case 'batch': {
      if (!Array.isArray(data.commands) || data.commands.length < 1 || data.commands.length > 8)
        throw new SiteError(400, 'Group one to eight commands.');
      const commands = data.commands.map((command: unknown) => {
        if (command && typeof command === 'object' && 'kind' in command && ['batch', 'seedDemo', 'resetDemo'].includes(String(command.kind)))
          throw new SiteError(400, 'Only individual site entries can be grouped.');
        return parseOperation(command);
      });
      return { kind: 'batch', row: { id }, commands };
    }
    case 'seedDemo': case 'resetDemo': return { kind: data.kind, row: { id } };
    case 'complete': return { kind: 'complete', row: { id }, requestId: data.requestId === undefined ? undefined : uuid(data.requestId) };
    case 'delivery': {
      const supplier = label(data.supplier, 'supplier name');
      const expected = quantity(data.expected, 'expected quantity');
      const received = quantity(data.received, 'received quantity');
      const damaged = quantity(data.damaged, 'damaged quantity');
      if (damaged > received) throw new SiteError(400, 'Damaged bags cannot exceed received bags.');
      return { kind: 'delivery', row: { id, supplier, expected, received, damaged,
        reference: optional(data.reference,'delivery slip') || undefined, material: label(data.material ?? 'Cement', 'material'), unit: label(data.unit ?? 'bags', 'unit'), date: day(data.date), notes: optional(data.notes, 'note'),
        usable: received - damaged, missing: Math.max(0, expected - received), excess: Math.max(0, received - expected) } };
    }
    case 'wage': {
      const worker = label(data.worker, 'worker name');
      const amount = quantity(data.amount, 'wage amount', true);
      const paid = quantity(data.paid, 'amount paid', true);
      if (paid > amount) throw new SiteError(400, 'Amount paid cannot exceed wages earned.');
      return { kind: 'wage', row: { id, worker, amount, paid, date: day(data.date) } };
    }
    case 'reminder':
      return { kind: 'reminder', row: { id, title: label(data.title, 'reminder'), dueAt: datetime(data.dueAt), description: optional(data.description, 'description'), entity: optional(data.entity, 'entity'), completed: false } };
    case 'reschedule':
      return { kind: 'reschedule', row: { id, dueAt: datetime(data.dueAt) }, requestId: data.requestId === undefined ? undefined : uuid(data.requestId) };
    default: return parseExtra(data, id);
  }
}
// Compare business fields under the same SQLite write lock as the insert.
const canonical = (value:unknown) => typeof value === 'string'
  ? value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase() : value;
function rejectDuplicate(ledger:Ledger, op:Operation) {
  const collections = {
    delivery:ledger.deliveries, wage:ledger.wages, reminder:ledger.reminders,
    expense:ledger.expenses, payment:ledger.payments, consumption:ledger.consumptions,
    incident:ledger.incidents, task:ledger.tasks, 'task-update':ledger.taskNotes
  };
  if (!(op.kind in collections)) return;
  const rows=collections[op.kind as keyof typeof collections];
  const proposed:Record<string,unknown>={...op.row};
  if(op.kind==='wage'||op.kind==='delivery') proposed.date ??= siteDay();
  const ignored=new Set(['id','completed','createdAt','overdue','usable','excess','missing','reference']);
  const identity = Object.entries(proposed)
    .filter(([k])=>!ignored.has(k) && !(op.kind==='delivery' && k==='notes'))
    .map(([k,v])=>[k,canonical(v)]);
  const signature = op.kind==='delivery' && proposed.reference
    ? [canonical(proposed.supplier),canonical(proposed.material),canonical(proposed.reference)]
    : identity;
  const savedKey='match:'+op.kind+':'+createHash('sha256').update(JSON.stringify(signature)).digest('hex');
  const duplicate=Boolean(ledger.receipts[savedKey]) || rows.some(item=>{
    const prior:Record<string,unknown>={...item};
    if(op.kind==='delivery'){
      if(canonical(prior.supplier)!==canonical(proposed.supplier)||canonical(prior.material)!==canonical(proposed.material)) return false;
      if(prior.reference && proposed.reference) return canonical(prior.reference)===canonical(proposed.reference);
    }
    return Object.keys(proposed).filter(k=>!ignored.has(k) && !(op.kind==='delivery' && k==='notes'))
      .every(k=>canonical(proposed[k])===canonical(prior[k]));
  });
  if(duplicate) throw new SiteError(409,'A matching '+op.kind+' is already in this shared register. Check the saved entry before continuing.');
  ledger.receipts[savedKey]='1';
}
export function applyOperation(ledger: Ledger, op: Operation, username?: string) {
  const fingerprint = createHash('sha256').update(JSON.stringify(op)).digest('hex');
  let key = 'create:' + op.row.id;
  if (op.kind === 'batch') key = 'batch:' + op.row.id;
  if (op.kind === 'seedDemo' || op.kind === 'resetDemo') key = 'demo:' + op.row.id;
  if (op.kind === 'reschedule' || op.kind === 'complete') key = 'change:' + (op.requestId ?? fingerprint);
  const prior = ledger.receipts[key];
  if (prior === fingerprint) return false;
  if (prior) throw new SiteError(409, 'This ID already belongs to another entry.');
  if (username) rejectDuplicate(ledger,op);
  switch (op.kind) {
    case 'batch':
      for (const command of op.commands) applyOperation(ledger, command, username);
      ledger.receipts[key] = fingerprint;
      return true;
    case 'delivery': ledger.deliveries.unshift({ ...op.row, date: op.row.date ?? siteDay() }); break;
    case 'reminder': ledger.reminders.unshift({ ...op.row, createdAt: new Date().toISOString() }); break;
    case 'wage': ledger.wages.unshift({ ...op.row, date: op.row.date ?? siteDay() }); break;
    case 'complete': case 'reschedule': {
      const reminder = ledger.reminders.find(row => row.id === op.row.id);
      if (!reminder) throw new SiteError(404, 'Reminder not found.');
      if (op.kind === 'complete') reminder.completed = true;
      else { reminder.dueAt = op.row.dueAt; reminder.completed = false; }
      break;
    }
    case 'resetDemo': {
      const receipts = Object.fromEntries(Object.entries(ledger.receipts).filter(([k]) => k.startsWith('demo:') && k !== 'demo:seeded'));
      Object.assign(ledger, emptyLedger(), { receipts });
      break;
    }
    case 'seedDemo': {
      if (!ledger.receipts['demo:seeded']) {
        seedDemo(ledger);
        ledger.receipts['demo:seeded'] = '1';
      }
      break;
    }
    default: applyExtra(ledger, structuredClone(op));
  }
  let recordId = op.row.id;
  if (op.kind === 'incident-update') recordId = op.row.incidentId;
  if (op.kind === 'expense-pay') recordId = op.row.expenseId;
  if (op.kind === 'task-update') recordId = op.row.taskId;
  ledger.activity.unshift({ id: fingerprint, kind: op.kind, recordId, at: new Date().toISOString(), username });
  ledger.receipts[key] = fingerprint;
  return true;
}
function seedDemo(ledger: Ledger) {
  const date = siteDay();
  const entries = [
    { kind: 'delivery', supplier: 'Sharma Traders', material: 'Cement', unit: 'bags', expected: 50, received: 48, damaged: 1 },
    { kind: 'worker', worker: 'Meena', role: 'Mason', rate: 850 },
    { kind: 'attendance', worker: 'Meena', status: 'present', date },
    { kind: 'payment', worker: 'Meena', amount: 400, date },
    { kind: 'expense', category: 'Transport', amount: 450, description: 'Sand delivery cart', entity: 'Delivery', status: 'paid', date },
    { kind: 'task', title: 'Check slab formwork', due: date, date, status: 'open', note: 'East wing' },
    { kind: 'reminder', title: 'Call aggregate supplier', dueAt: new Date(Date.now() + 86400000).toISOString() },
  ];
  entries.forEach((record, index) => applyOperation(ledger, parseOperation({ ...record, id: '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0') })));
}
