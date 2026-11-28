import { describe, expect, it } from 'vitest';
import { addMonthsIso, dueItems, type RecordView } from '../backend/src/engines/assets';

const rec = (o: Partial<RecordView>): RecordView => ({ id: 'r', assetId: 'a', kind: 'insurance', date: '2026-01-01', amountCents: null, value: null, note: '', dueDate: null, odometerKm: null, nextKm: null, ref: null, doneAt: null, renewMonths: null, renewedFrom: null, createdAt: '', ...o }) as RecordView;

describe('due history helpers', () => {
  it('adds calendar months and clamps end of month', () => {
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsIso('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsIso('2026-11-28', 24)).toBe('2028-11-28');
    expect(addMonthsIso('2026-12-15', 1)).toBe('2027-01-15');
  });
  it('done records leave the upcoming list but stay in the history', () => {
    const rs = [rec({ id: '1', dueDate: '2026-12-01' }), rec({ id: '2', dueDate: '2026-11-01', doneAt: '2026-11-02' })];
    expect(dueItems(rs, '2026-11-28').map((d) => d.id)).toEqual(['1']);
  });
});
