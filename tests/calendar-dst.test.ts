import { describe, expect, it } from 'vitest';
import { parseEvents } from '../backend/src/integrations/caldav.js';
const ics = (tz: boolean) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${tz ? 'BEGIN:VTIMEZONE\r\nTZID:Europe/Paris\r\nBEGIN:DAYLIGHT\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nTZNAME:CEST\r\nDTSTART:19700329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\nEND:DAYLIGHT\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n' : ''}BEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Yoga\r\nDTSTART;TZID=Europe/Paris:20261019T180000\r\nDTEND;TZID=Europe/Paris:20261019T190000\r\nRRULE:FREQ=WEEKLY;COUNT=4\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
describe('dst', () => {
  it('keeps 18:00 local across the 25 Oct 2026 change', () => {
    const ev = parseEvents(ics(true), new Date('2026-10-01T00:00:00Z'), new Date('2026-11-30T00:00:00Z'));
    expect(ev.map((e) => e.start)).toEqual(['2026-10-19T16:00:00.000Z', '2026-10-26T17:00:00.000Z', '2026-11-02T17:00:00.000Z', '2026-11-09T17:00:00.000Z']);
  });
});
