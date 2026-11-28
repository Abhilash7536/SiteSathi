import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyOperations, parseExtra, applyExtra, workerBalance, expenditure, stockRows } from '../lib/operations';
function fixture() {
    const state = { ...emptyOperations(), deliveries: [{ received: 95, damaged: 3, material: 'Cement', unit: 'bags' }], wages: [{ worker: 'Ramesh', amount: 4200, paid: 2000, date: '2026-11-27' }] };
    const save = (kind: string, fields: Record<string, unknown>) => applyExtra(state, parseExtra({ kind, ...fields }, crypto.randomUUID()));
    return { state, save };
}
const date = '2026-11-27';
test('wage balance, payment history and spend use payments once', () => {
    const { state, save } = fixture();
    save('payment', { worker: 'ramesh', amount: 1200, date });
    assert.deepEqual(workerBalance(state, 'Ramesh'), { earned: 4200, paid: 3200, outstanding: 1000 });
    assert.equal(expenditure(state, date), 3200);
    assert.throws(() => save('payment', { worker: 'Ramesh', amount: 1001, date }));
    save('expense', { category: 'Transport', description: 'Site taxi', amount: 300, date, status: 'unpaid' });
    assert.equal(expenditure(state), 3200);
    save('expense-pay', { expenseId: state.expenses[0].id, date: '2026-11-28' });
    assert.equal(expenditure(state, date), 3200);
    assert.equal(expenditure(state, '2026-11-28'), 300);
    assert.equal(expenditure(state), 3500);
    assert.throws(() => save('expense-pay', { expenseId: state.expenses[0].id, date: '2026-11-29' }));
    assert.throws(() => save('expense', { category: 'wages', description: 'Ramesh', amount: 100, date, status: 'paid' }));
});
test('attendance accrues dated earnings once at the registered rate', () => {
    const { state, save } = fixture();
    save('worker', { worker: 'Asha', role: 'Mason', rate: 900 });
    save('attendance', { worker: 'ASHA', date, status: 'half-day' });
    assert.equal(workerBalance(state, 'Asha').earned, 450);
    assert.throws(() => save('attendance', { worker: 'asha', date, status: 'present' }));
});
test('material issues reduce usable stock without underflow', () => {
    const { state, save } = fixture();
    save('consumption', { material: 'cement', unit: 'bags', quantity: 90, date });
    assert.equal(stockRows(state)[0].quantity, 2);
    assert.throws(() => save('consumption', { material: 'cement', unit: 'bags', quantity: 3, date }));
});
test('task updates preserve notes, dates and incident details validate', () => {
    const { state, save } = fixture();
    save('task', { title: 'Slab formwork', due: date, status: 'open', date, note: 'Layout started' });
    save('task-update', { taskId: state.tasks[0].id, status: 'done', note: 'Inspection complete', date });
    assert.equal(state.tasks[0].status, 'done');
    assert.equal(state.taskNotes.length, 2);
    assert.throws(() => save('incident', { worker: 'Asha', at: '2026-02-31T10:00', description: 'Trip', status: 'open' }));
    save('incident', { worker: 'Asha', at: date + 'T10:00', description: 'Trip', status: 'open', injury: 'Bruise' });
    save('incident-update', { incidentId: state.incidents[0].id, status: 'closed', assistance: 'Clinic visit recorded' });
    assert.equal(state.incidents[0].status, 'closed');
    assert.equal(state.incidents[0].assistance, 'Clinic visit recorded');
});
