type Worker = {
    id: string;
    worker: string;
    role: string;
    rate: number;
};
type Attendance = {
    id: string;
    worker: string;
    date: string;
    status: 'present' | 'half-day' | 'absent';
    earned: number;
};
type Payment = {
    id: string;
    worker: string;
    amount: number;
    date: string;
};
type Expense = {
    id: string;
    category: string;
    amount: number;
    description: string;
    date: string;
    entity: string;
    status: 'paid' | 'unpaid';
    paidDate?: string;
};
type Consumption = {
    id: string;
    material: string;
    unit: string;
    quantity: number;
    note: string;
    date: string;
};
type TaskStatus = 'open' | 'in progress' | 'done';
type Task = {
    id: string;
    title: string;
    due: string;
    status: TaskStatus;
    date: string;
    note: string;
};
type TaskUpdate = {
    id: string;
    taskId: string;
    status: TaskStatus;
    date: string;
    note: string;
};
type Incident = {
    id: string;
    worker: string;
    at: string;
    description: string;
    injury: string;
    assistance: string;
    status: 'open' | 'closed';
};
export type ExtraState = {
    workers: Worker[];
    attendance: Attendance[];
    payments: Payment[];
    expenses: Expense[];
    consumptions: Consumption[];
    tasks: Task[];
    taskNotes: TaskUpdate[];
    incidents: Incident[];
};
export type OperationalState = ExtraState & {
    deliveries: {
        material?: string;
        unit?: string;
        received: number;
        damaged: number;
    }[];
    wages: {
        worker: string;
        amount: number;
        paid: number;
        date?: string;
    }[];
};
export type ExtraOperation = {
    kind: 'worker';
    row: Worker;
} | {
    kind: 'attendance';
    row: Attendance;
} | {
    kind: 'payment';
    row: Payment;
} | {
    kind: 'expense';
    row: Expense;
} | {
    kind: 'expense-pay';
    row: {
        id: string;
        expenseId: string;
        date: string;
    };
} | {
    kind: 'consumption';
    row: Consumption;
} | {
    kind: 'task';
    row: Task;
} | {
    kind: 'task-update';
    row: TaskUpdate;
} | {
    kind: 'incident';
    row: Incident;
} | {
    kind: 'incident-update';
    row: {
        id: string;
        incidentId: string;
        status: 'open' | 'closed';
        assistance: string;
    };
};
export const emptyOperations = (): ExtraState => ({ workers: [], attendance: [], payments: [], expenses: [], consumptions: [], tasks: [], taskNotes: [], incidents: [] });
export class OperationsError extends Error {
    status: number;
    constructor(status: number, message: string) { super(message); this.status = status; }
}
function invalid(message: string): never { throw new OperationsError(400, message); }
export function siteDay(now = new Date()) {
    return new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10);
}
export function newRecordId(): string {
    if (typeof globalThis.crypto.randomUUID === 'function')
        return globalThis.crypto.randomUUID();
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
function dateOnly(value: unknown) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value))
        return invalid('Choose a valid date.');
    const parsed = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value)
        return invalid('Choose a valid date.');
    return value;
}
function text(value: unknown, field: string, optional = false) {
    if (optional && (value === undefined || value === ''))
        return '';
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 300 || /[\u0000-\u001f]/u.test(value))
        return invalid('Enter a valid ' + field + ' (up to 300 characters).');
    return value.trim().normalize('NFC');
}
function amount(value: unknown, zero = false) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (!zero && value === 0) || value > 1e9 || Math.round(value * 100) / 100 !== value)
        return invalid('Enter a valid amount with up to two decimal places.');
    return value;
}
function choice<T extends string>(value: unknown, options: readonly T[]): T {
    if (!options.includes(value as T))
        return invalid('Choose one of the listed statuses.');
    return value as T;
}
export function parseExtra(data: Record<string, unknown>, id: string): ExtraOperation {
    const kind = data.kind;
    switch (kind) {
        case 'worker': return { kind, row: { id, worker: text(data.worker, 'worker name'), role: text(data.role, 'role'), rate: amount(data.rate, true) } };
        case 'attendance': return { kind, row: { id, worker: text(data.worker, 'worker name'), date: dateOnly(data.date), status: choice(data.status, ['present', 'half-day', 'absent']), earned: 0 } };
        case 'payment': return { kind, row: { id, worker: text(data.worker, 'worker name'), date: dateOnly(data.date), amount: amount(data.amount) } };
        case 'expense': {
            const category = text(data.category, 'category');
            if (/^(?:wages?|labou?r(?: wages?| payments?)?|salar(?:y|ies)|मजदूरी|मज़दूरी)$/iu.test(category))
                return invalid('Record wages under Labour and wages so each payment is counted once.');
            return { kind, row: { id, category, amount: amount(data.amount), description: text(data.description, 'description'), date: dateOnly(data.date), entity: text(data.entity, 'association', true), status: choice(data.status, ['paid', 'unpaid']) } };
        }
        case 'expense-pay': return { kind, row: { id, expenseId: text(data.expenseId, 'expense'), date: dateOnly(data.date) } };
        case 'incident-update': return { kind, row: { id, incidentId: text(data.incidentId, 'incident'), status: choice(data.status, ['open', 'closed']), assistance: text(data.assistance, 'assistance details', true) } };
        case 'consumption': return { kind, row: { id, material: text(data.material, 'material'), unit: text(data.unit, 'unit'), quantity: amount(data.quantity), note: text(data.note, 'note', true), date: dateOnly(data.date) } };
        case 'task': return { kind, row: { id, title: text(data.title, 'activity'), due: dateOnly(data.due), status: choice(data.status, ['open', 'in progress', 'done']), date: dateOnly(data.date), note: text(data.note, 'progress note', true) } };
        case 'task-update': return { kind, row: { id, taskId: text(data.taskId, 'task'), status: choice(data.status, ['open', 'in progress', 'done']), date: dateOnly(data.date), note: text(data.note, 'progress note', true) } };
        case 'incident': {
            if (typeof data.at !== 'string' || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.at))
                return invalid('Choose a valid incident time in India.');
            dateOnly(data.at.slice(0, 10));
            return { kind, row: { id, worker: text(data.worker, 'worker'), at: data.at, description: text(data.description, 'incident description'), injury: text(data.injury, 'injury details', true), assistance: text(data.assistance, 'assistance details', true), status: choice(data.status, ['open', 'closed']) } };
        }
        default: return invalid('Unknown record type.');
    }
}
const norm = (s: string) => s.trim().normalize('NFC').toLowerCase();
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function workerBalance(s: Pick<OperationalState, 'wages' | 'attendance' | 'payments'>, name: string) {
    const match = (r: {
        worker: string;
    }) => norm(r.worker) === norm(name);
    const earned = round(s.wages.filter(match).reduce((v, r) => v + r.amount, 0) + s.attendance.filter(match).reduce((v, r) => v + r.earned, 0));
    const paid = round(s.wages.filter(match).reduce((v, r) => v + r.paid, 0) + s.payments.filter(match).reduce((v, r) => v + r.amount, 0));
    return { earned, paid, outstanding: round(earned - paid) };
}
export function expenditure(s: Pick<OperationalState, 'expenses' | 'wages' | 'payments'>, date?: string) {
    const match = (r: {
        date?: string;
    }) => !date || r.date === date;
    return round(s.expenses.filter(r => (!date || (r.paidDate || r.date) === date) && r.status === 'paid').reduce((v, r) => v + r.amount, 0)
        + s.wages.filter(match).reduce((v, r) => v + r.paid, 0) + s.payments.filter(match).reduce((v, r) => v + r.amount, 0));
}
export function stockRows(s: Pick<OperationalState, 'deliveries' | 'consumptions'>) {
    const rows = new Map<string, {
        material: string;
        unit: string;
        quantity: number;
    }>();
    function add(material: string, unit: string, quantity: number) {
        const key = JSON.stringify([norm(material), norm(unit)]);
        const row = rows.get(key) || { material, unit, quantity: 0 };
        row.quantity = round(row.quantity + quantity);
        rows.set(key, row);
    }
    for (const d of s.deliveries)
        add(d.material || 'Cement', d.unit || 'bags', d.received - d.damaged);
    for (const c of s.consumptions)
        add(c.material, c.unit, -c.quantity);
    return Array.from(rows.values());
}
export function applyExtra(s: OperationalState, op: ExtraOperation) {
    switch (op.kind) {
        case 'worker':
            if (s.workers.some(w => norm(w.worker) === norm(op.row.worker)))
                throw new OperationsError(409, 'A worker with this name is already registered.');
            s.workers.unshift(op.row);
            break;
        case 'attendance': {
            const worker = s.workers.find(w => norm(w.worker) === norm(op.row.worker));
            if (!worker)
                return invalid('Register the worker and daily rate before marking attendance.');
            if (s.attendance.some(a => norm(a.worker) === norm(worker.worker) && a.date === op.row.date))
                throw new OperationsError(409, 'Attendance is already recorded for this worker and day.');
            const factor = { 'present': 1, 'half-day': 0.5, 'absent': 0 }[op.row.status];
            s.attendance.unshift({ ...op.row, worker: worker.worker, earned: round(worker.rate * factor) });
            break;
        }
        case 'payment':
            if (op.row.amount > workerBalance(s, op.row.worker).outstanding)
                return invalid('Payment exceeds the outstanding wages for this worker.');
            s.payments.unshift(op.row);
            break;
        case 'expense':
            s.expenses.unshift(op.row);
            break;
        case 'expense-pay': {
            const expense = s.expenses.find(r => r.id === op.row.expenseId);
            if (!expense)
                throw new OperationsError(404, 'Expense no longer exists.');
            if (expense.status === 'paid')
                throw new OperationsError(409, 'Expense is already paid.');
            if (op.row.date < expense.date)
                return invalid('Payment date must be on or after the expense date.');
            expense.paidDate = op.row.date;
            expense.status = 'paid';
            break;
        }
        case 'consumption': {
            const stock = stockRows(s).find(r => norm(r.material) === norm(op.row.material) && norm(r.unit) === norm(op.row.unit));
            if (!stock || stock.quantity < op.row.quantity)
                return invalid('Consumption exceeds available usable stock for this material and unit.');
            s.consumptions.unshift({ ...op.row, material: stock.material, unit: stock.unit });
            break;
        }
        case 'task':
            s.tasks.unshift(op.row);
            if (op.row.note)
                s.taskNotes.unshift({ id: op.row.id, taskId: op.row.id, date: op.row.date, status: op.row.status, note: op.row.note });
            break;
        case 'task-update': {
            const task = s.tasks.find(t => t.id === op.row.taskId);
            if (!task)
                throw new OperationsError(404, 'Task no longer exists.');
            task.status = op.row.status;
            s.taskNotes.unshift(op.row);
            break;
        }
        case 'incident':
            s.incidents.unshift(op.row);
            break;
        case 'incident-update': {
            const incident = s.incidents.find(r => r.id === op.row.incidentId);
            if (!incident)
                throw new OperationsError(404, 'Incident no longer exists.');
            incident.status = op.row.status;
            if (op.row.assistance)
                incident.assistance = op.row.assistance;
            break;
        }
    }
}
