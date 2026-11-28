import { describe, expect, it } from 'vitest';
import { toCsv } from '../backend/src/engines/finance/export.js';

describe('finance CSV export', () => {
  it('is spreadsheet-friendly (BOM, ; separator, decimal comma) and quotes safely', () => {
    const csv = toCsv([{ account: 'Courant', date: '2026-11-03', payee: 'CB "Boulangerie"; Paris', category: 'Courses', notes: 'a\nb', amount: -1234, kind: 'dépense' }]);
    expect(csv.startsWith('﻿')).toBe(true);
    const lines = csv.replace(/\r\n$/, '').split('\r\n');
    expect(lines[0]).toBe('﻿Compte;Date;Libellé;Catégorie;Notes;Montant (€);Type');
    expect(lines[1]).toContain('"CB ""Boulangerie""; Paris"');
    expect(lines[1]).toContain('-12,34;dépense');
  });
  it('neutralises formula injection coming from imported statement labels', () => {
    const csv = toCsv([{ account: 'C', date: '2026-01-01', payee: '=HYPERLINK("http://evil")', category: '', notes: '+cmd', amount: 100, kind: 'revenu' }]);
    expect(csv).toContain("\"'=HYPERLINK(\"\"http://evil\"\")\"");
    expect(csv).toContain(";'+cmd;");
  });
});
