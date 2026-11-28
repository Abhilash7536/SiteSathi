import { useState, type FormEvent } from 'react';
import { expenditure, newRecordId, siteDay, stockRows, workerBalance, type OperationalState } from '../lib/operations';
import './operations.css';
type State = Omit<OperationalState, 'deliveries' | 'wages'> & {
    deliveries: (OperationalState['deliveries'][number] & {
        id: string;
        supplier: string;
        reference?: string;
        expected: number;
        date?: string;
        notes?: string;
    })[];
    wages: (OperationalState['wages'][number] & {
        id: string;
    })[];
    reminders: {
        id: string;
        title: string;
        dueAt: string;
        completed?: boolean;
    }[];
    activity?: {
        id: string;
        kind: string;
        at: string;
        recordId: string;
    }[];
};
export type Section = 'labour' | 'inventory' | 'expenses' | 'progress' | 'reports' | 'dashboard';
type Props = {
    section: Section;
    state: State;
    onSave: (payload: Record<string, unknown>) => Promise<unknown>;
};
type Field = {
    key: string;
    label: string;
    type?: 'number' | 'date' | 'datetime-local';
    options?: {
        value: string;
        label: string;
    }[];
    optional?: boolean;
    initial?: string;
    min?: number;
};
type Action = {
    kind: string;
    label: string;
    fields: Field[];
};
type Entry = {
    key: string;
    date: string;
    type: string;
    title: string;
    details: string[];
};
const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n);
const simple = (key: string, label: string, optional = false): Field => ({ key, label, optional });
const choices = (key: string, label: string, items: string[]): Field => ({ key, label, options: items.map(value => ({ value, label: value })) });
const num = (key: string, label: string, min = 0.01): Field => ({ key, label, type: 'number', min });
const day = (key = 'date', label = 'Date'): Field => ({ key, label, type: 'date', initial: siteDay() });
function workerNames(s: State) {
    const names = new Map<string, string>();
    for (const row of [...s.workers, ...s.wages])
        if (!names.has(row.worker.toLowerCase()))
            names.set(row.worker.toLowerCase(), row.worker);
    return [...names.values()].sort((a, b) => a.localeCompare(b));
}
function actions(section: Section, s: State): Action[] {
    const worker = (names: string[]) => choices('worker', 'Worker', names);
    switch (section) {
        case 'labour': return [
            { kind: 'worker', label: 'Register worker', fields: [simple('worker', 'Worker name'), simple('role', 'Role'), num('rate', 'Daily wage rate (₹)', 0)] },
            { kind: 'attendance', label: 'Mark attendance', fields: [worker(s.workers.map(w => w.worker)), day(), choices('status', 'Attendance', ['present', 'half-day', 'absent'])] },
            { kind: 'payment', label: 'Record payment', fields: [worker(workerNames(s).filter(w => workerBalance(s, w).outstanding > 0)), num('amount', 'Payment amount (₹)'), day()] }
        ];
        case 'inventory': return [{ kind: 'consumption', label: 'Record consumption', fields: [{ key: 'stock', label: 'Material and unit', options: stockRows(s).filter(r => r.quantity > 0).map(r => ({ value: JSON.stringify([r.material, r.unit]), label: r.material + ' · ' + r.quantity + ' ' + r.unit + ' available' })) }, num('quantity', 'Quantity used'), day(), simple('note', 'Usage note', true)] }];
        case 'expenses': return [
            { kind: 'expense', label: 'Record expense', fields: [choices('category', 'Category', ['Materials', 'Transport', 'Equipment', 'Utilities', 'Other']), num('amount', 'Amount (₹)'), simple('description', 'Description'), day(), simple('entity', 'Supplier or worker', true), choices('status', 'Payment status', ['paid', 'unpaid'])] },
            { kind: 'expense-pay', label: 'Mark expense paid', fields: [{ key: 'expenseId', label: 'Unpaid expense', options: s.expenses.filter(e => e.status === 'unpaid').map(e => ({ value: e.id, label: e.description + ' · ' + money(e.amount) })) }, day('date', 'Payment date')] }
        ];
        case 'progress': return [
            { kind: 'task', label: 'Add activity', fields: [simple('title', 'Construction activity'), day('due', 'Expected completion'), choices('status', 'Task status', ['open', 'in progress', 'done']), day(), simple('note', 'Daily progress note', true)] },
            { kind: 'task-update', label: 'Update activity', fields: [{ key: 'taskId', label: 'Construction activity', options: s.tasks.map(t => ({ value: t.id, label: t.title })) }, choices('status', 'New status', ['in progress', 'done', 'open']), day(), simple('note', 'Daily progress note', true)] },
            { kind: 'incident', label: 'Record incident', fields: [simple('worker', 'Worker name'), { key: 'at', label: 'Incident time (India)', type: 'datetime-local', initial: new Date(Date.now() + 330 * 60000).toISOString().slice(0, 16) }, simple('description', 'Incident description'), simple('injury', 'Injury details', true), simple('assistance', 'Hospital or assistance', true), choices('status', 'Follow-up status', ['open', 'closed'])] },
            { kind: 'incident-update', label: 'Update follow-up', fields: [{ key: 'incidentId', label: 'Incident', options: s.incidents.map(r => ({ value: r.id, label: r.worker + ' · ' + r.description })) }, choices('status', 'Follow-up status', ['closed', 'open']), simple('assistance', 'Updated assistance details', true)] }
        ];
        default: return [];
    }
}
function eventRows(s: State): Entry[] {
    const rows: Entry[] = [];
    function add(id: string, date: string | undefined, type: string, title: string, ...details: string[]) { rows.push({ key: type + id, date: date || '', type, title, details: details.filter(Boolean) }); }
    for (const r of s.workers) {
        const recorded = s.activity?.find(a => a.kind === 'worker' && a.recordId === r.id);
        add(r.id, recorded ? siteDay(new Date(recorded.at)) : undefined, 'Worker registration', r.worker, r.role, money(r.rate) + ' per day');
    }
    for (const r of s.deliveries)
        add(r.id, r.date, 'Delivery', r.supplier + ' · ' + (r.material || 'Cement'), r.expected + ' ordered · ' + r.received + ' received · ' + r.damaged + ' damaged', Math.max(0, r.expected - r.received) + ' missing · ' + (r.received - r.damaged) + ' usable ' + (r.unit || 'bags'), r.notes || '');
    for (const r of s.consumptions)
        add(r.id, r.date, 'Consumption', r.material, r.quantity + ' ' + r.unit + ' used', r.note);
    for (const r of s.wages)
        add(r.id, r.date, 'Wage entry', r.worker, money(r.amount) + ' earned · ' + money(r.paid) + ' paid at entry');
    for (const r of s.payments)
        add(r.id, r.date, 'Wage payment', r.worker, money(r.amount) + ' paid');
    for (const r of s.attendance)
        add(r.id, r.date, 'Attendance', r.worker, r.status + ' · ' + money(r.earned) + ' earned');
    for (const r of s.expenses) {
        add(r.id, r.date, 'Expense', r.description, r.category + ' · ' + money(r.amount) + ' · ' + r.status, r.entity);
        if (r.paidDate)
            add(r.id, r.paidDate, 'Expense payment', r.description, money(r.amount) + ' paid', r.entity);
    }
    for (const r of s.tasks)
        add(r.id, r.date, 'Activity', r.title, 'Due ' + r.due + ' · ' + r.status);
    for (const r of s.taskNotes)
        add(r.id, r.date, 'Progress note', s.tasks.find(t => t.id === r.taskId)?.title || 'Activity', r.status, r.note);
    for (const r of s.incidents)
        add(r.id, r.at.slice(0, 10), 'Safety incident', r.worker, r.at.slice(11) + ' IST · ' + r.description, r.injury, r.assistance, 'Follow-up ' + r.status);
    for (const r of s.reminders)
        add(r.id, siteDay(new Date(r.dueAt)), 'Reminder due', r.title, new Date(r.dueAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) + ' IST', r.completed ? 'Completed' : 'Pending');
    return rows.sort((a, b) => b.date.localeCompare(a.date));
}
function historyRows(s: State, records: Entry[]): Entry[] {
    if (!s.activity?.length)
        return records.filter(r => r.type !== 'Reminder due');
    const names: Record<string, string> = { worker: 'Worker registered', attendance: 'Attendance recorded', payment: 'Wage payment recorded', expense: 'Expense recorded', 'expense-pay': 'Expense paid', consumption: 'Material consumed', task: 'Activity created', 'task-update': 'Activity updated', incident: 'Safety incident recorded', 'incident-update': 'Incident follow-up updated', delivery: 'Delivery recorded', wage: 'Wages recorded', reminder: 'Reminder created', reschedule: 'Reminder rescheduled', complete: 'Reminder completed' };
    return [...s.activity].sort((a, b) => b.at.localeCompare(a.at)).map(event => {
        const linked = records.find(r => r.key === r.type + event.recordId || r.key === r.type + event.id);
        const worker = s.workers.find(w => w.id === event.recordId);
        const label = names[event.kind] || event.kind.replace(/[-_]/g, ' ');
        return { key: 'event' + event.id, date: siteDay(new Date(event.at)), type: label, title: linked?.title || worker?.worker || label, details: [new Date(event.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) + ' IST', ...(linked?.details || []), ...(worker ? [worker.role + ' · ' + money(worker.rate) + '/day'] : [])] };
    });
}
function Records({ rows, empty }: {
    rows: Entry[];
    empty: string;
}) {
    return <div className="op-records">{rows.length ? rows.map(r => <details key={r.key}><summary><span><strong>{r.title}</strong><small>{r.type} {r.date && ' · ' + r.date}</small></span><span className="op-chevron" aria-hidden="true">⌄</span></summary><div className="op-detail">{r.details.map((v, i) => <div key={i}>{v}</div>)}</div></details>) : <p className="op-empty">{empty}</p>}</div>;
}
function Metrics({ items }: {
    items: [
        string,
        string | number
    ][];
}) {
    return <dl className="op-metrics">{items.map(([k, v], index) => <div key={k + index}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
function Editor({ action, onSave, onClose }: {
    action: Action;
    onSave: Props['onSave'];
    onClose: () => void;
}) {
    const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(action.fields.map(f => [f.key, f.initial ?? f.options?.[0]?.value ?? ''])));
    const [pending, setPending] = useState<Record<string, unknown> | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    function review(e: FormEvent) {
        e.preventDefault();
        setError('');
        const body: Record<string, unknown> = { kind: action.kind, id: newRecordId() };
        for (const f of action.fields) {
            if (f.key === 'stock') {
                const [material, unit] = JSON.parse(values.stock) as string[];
                body.material = material;
                body.unit = unit;
            }
            else
                body[f.key] = f.type === 'number' ? Number(values[f.key]) : values[f.key].trim();
        }
        setPending(body);
    }
    async function confirm() {
        if (!pending || busy)
            return;
        setBusy(true);
        setError('');
        try {
            await onSave({ ...pending, confirmed: true });
            onClose();
        }
        catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
        }
        finally {
            setBusy(false);
        }
    }
    return <section className="op-editor" aria-label={action.label}><h3>{pending ? 'Review before saving' : action.label}</h3>
    {pending ? <><dl className="op-preview">{action.fields.map(f => <div key={f.key}><dt>{f.label}</dt><dd>{f.options?.find(o => o.value === values[f.key])?.label || values[f.key] || '—'}</dd></div>)}</dl><div className="op-actions"><button type="button" disabled={busy} onClick={confirm}>{busy ? 'Saving…' : 'Confirm and save'}</button><button type="button" disabled={busy} onClick={() => { setPending(null); setError(''); }}>Edit</button><button type="button" disabled={busy} onClick={onClose}>Cancel</button></div></> :
            <form onSubmit={review}><div className="op-fields">{action.fields.map(f => <label key={f.key}>{f.label}{f.optional ? ' (optional)' : ''}
    {f.options ? <select value={values[f.key]} required onChange={e => setValues({ ...values, [f.key]: e.target.value })}>{!f.options.length && <option value="">No eligible records</option>}{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select> :
                        <input type={f.type || 'text'} step={f.type === 'number' ? '0.01' : undefined} min={f.min} max={f.type === 'number' ? 1e9 : undefined} maxLength={300} value={values[f.key]} required={!f.optional} onChange={e => setValues({ ...values, [f.key]: e.target.value })}/>}</label>)}</div><div className="op-actions"><button>Review entry</button><button type="button" onClick={onClose}>Cancel</button></div></form>}
    {error && <p role="alert">{error}</p>}</section>;
}
export default function Operations({ section, state: s, onSave }: Props) {
    const [active, setActive] = useState(''), [search, setSearch] = useState(''), [date, setDate] = useState(siteDay()), [worker, setWorker] = useState(''), [tab, setTab] = useState('Daily report'), [workerFilter, setWorkerFilter] = useState('All workers'), [notice, setNotice] = useState('');
    const today = siteDay(), all = eventRows(s), options = actions(section, s), selected = options.find(a => a.kind === active);
    const names = workerNames(s), match = (r: Entry) => [r.title, r.type, r.date, ...r.details].join(' ').toLowerCase().includes(search.toLowerCase());
    const roster = names.filter(w => (w + ' ' + (s.workers.find(r => r.worker.toLowerCase() === w.toLowerCase())?.role || '')).toLowerCase().includes(search.toLowerCase()) && (workerFilter !== 'Outstanding wages' || workerBalance(s, w).outstanding > 0));
    const attendance = s.attendance.filter(r => r.date === today && r.status !== 'absent').length;
    const overdue = s.tasks.filter(t => t.status !== 'done' && t.due < today).length;
    const recent = historyRows(s, all);
    const label = { inventory: 'Stock and consumption', labour: 'Worker records', expenses: 'Site expenses', progress: 'Site progress and safety', reports: 'Site reports', dashboard: 'Site operations' }[section];
    return <section className="operations" aria-label={label}>
    <div className="op-head"><h2>{label}</h2><div className="op-actions">{options.map(a => <button type="button" key={a.kind} disabled={!!active} onClick={() => { setActive(a.kind); setNotice(''); }}>{a.label}</button>)}</div></div>
    {selected && <Editor key={selected.kind} action={selected} onSave={async (body) => { await onSave(body); setNotice('Record saved.'); }} onClose={() => setActive('')}/>}
    {notice && <p role="status">{notice}</p>}
    {section === 'inventory' && <><Metrics items={stockRows(s).map(r => [r.material, r.quantity + ' ' + r.unit])}/><Records rows={all.filter(r => r.type === 'Consumption')} empty="No material consumption recorded yet."/></>}
    {section === 'labour' && <><div className="op-fields"><label>Search workers<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or role"/></label><label>Filter<select value={workerFilter} onChange={e => setWorkerFilter(e.target.value)}><option>All workers</option><option>Outstanding wages</option></select></label></div>
      <div className="op-roster">{roster.map(w => { const record = s.workers.find(r => r.worker.toLowerCase() === w.toLowerCase()); return <button type="button" key={w} aria-pressed={worker === w} onClick={() => setWorker(worker === w ? '' : w)}><strong>{w}</strong><span>{record ? record.role + ' · ' + money(record.rate) + '/day' : 'Wage ledger'}</span><b>{money(workerBalance(s, w).outstanding)} due</b></button>; })}</div>
      {!roster.length && <p className="op-empty">No matching workers.</p>}{worker && <><h3>{worker}</h3><Metrics items={Object.entries(workerBalance(s, worker)).map(([k, v]) => [k, money(v)])}/><h4>Attendance, wages and payment history</h4><Records rows={all.filter(r => ['Attendance', 'Wage entry', 'Wage payment'].includes(r.type) && r.title.toLowerCase() === worker.toLowerCase())} empty="No entries for this worker yet."/></>}</>}
    {section === 'expenses' && <><Metrics items={[['Paid today', money(expenditure(s, today))], ['Total paid', money(expenditure(s))], ['Unpaid expenses', money(s.expenses.filter(r => r.status === 'unpaid').reduce((v, r) => v + r.amount, 0))]]}/><p className="op-caption">Paid totals include wage payments. Material deliveries affect stock only.</p><Records rows={all.filter(r => r.type === 'Expense')} empty="No site expenses recorded yet."/></>}
    {section === 'progress' && <><Metrics items={[['Pending activities', s.tasks.filter(t => t.status !== 'done').length], ['Overdue activities', overdue], ['Open incident follow-ups', s.incidents.filter(i => i.status === 'open').length]]}/><Records rows={all.filter(r => ['Activity', 'Progress note', 'Safety incident'].includes(r.type))} empty="No activities or incidents recorded yet."/></>}
    {section === 'dashboard' && <><Metrics items={[['Workers on site today', attendance], ['Overdue activities', overdue], ['Deliveries with discrepancies', s.deliveries.filter(d => d.received !== d.expected || d.damaged > 0).length], ['Paid today', money(expenditure(s, today))]]}/><h3>Usable stock</h3>{s.deliveries.length ? <Metrics items={stockRows(s).map(r => [r.material, r.quantity + ' ' + r.unit])}/> : <p className="op-empty">No stock recorded.</p>}<h3>Upcoming reminders</h3><Records rows={s.reminders.filter(r => !r.completed && Date.parse(r.dueAt) >= Date.now()).sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, 3).map(r => ({ key: r.id, date: siteDay(new Date(r.dueAt)), type: new Date(r.dueAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) + ' IST', title: r.title, details: ['Scheduled'] }))} empty="No upcoming reminders."/><h3>Recent expenses</h3><Records rows={all.filter(r => r.type === 'Expense').slice(0, 3)} empty="No expenses yet."/><h3>Recent activity</h3><Records rows={recent.slice(0, 5)} empty="Saved entries will appear here."/></>}
    {section === 'reports' && <><div className="op-fields"><label>View<select value={tab} onChange={e => setTab(e.target.value)}><option>Daily report</option><option>All records</option><option>Activity history</option></select></label>{tab === 'Daily report' && <label>Report date (India)<input type="date" required value={date} onChange={e => setDate(e.target.value)}/></label>}<label>Search records<input type="search" placeholder="Worker, material, note…" value={search} onChange={e => setSearch(e.target.value)}/></label></div>{tab === 'Daily report' && <Metrics items={[['Usable material deliveries', s.deliveries.filter(d => d.date === date && d.received > d.damaged).length], ['Workers present', s.attendance.filter(r => r.date === date && r.status !== 'absent').length], ['Paid expenditure', money(expenditure(s, date))]]}/>}<Records rows={(tab === 'Activity history' ? recent : all).filter(r => (tab !== 'Daily report' || r.date === date) && match(r))} empty="No records match this report."/></>}
  </section>;
}
