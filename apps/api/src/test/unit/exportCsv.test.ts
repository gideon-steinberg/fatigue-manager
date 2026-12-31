import { describe, expect, it } from 'vitest';
import { escapeCsvCell, formatCsv } from '../../services/exportCsv.js';

describe('RFC 4180 CSV exporter helpers', () => {
  it('escapes commas, double quotes, newlines, booleans, and nulls per RFC 4180', () => {
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell(true)).toBe('true');
    expect(escapeCsvCell(false)).toBe('false');
    expect(escapeCsvCell(7)).toBe('7');
    expect(escapeCsvCell('Simple note')).toBe('Simple note');
    expect(escapeCsvCell('Headache, tired')).toBe('"Headache, tired"');
    expect(escapeCsvCell('Said "take a break"')).toBe('"Said ""take a break"""');
    expect(escapeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    expect(escapeCsvCell('Line 1\r\nLine 2')).toBe('"Line 1\r\nLine 2"');
  });

  it('formats header and data rows with CRLF line endings', () => {
    const csv = formatCsv(
      ['id', 'label', 'notes', 'times_are_estimated'],
      [
        ['1', 'Illness', 'Mild cold, resting', false],
        ['2', 'Walk', 'Quoted "est."\nsecond line', true],
        ['3', 'Quiet rest', null, false],
      ],
    );

    expect(csv).toBe(
      'id,label,notes,times_are_estimated\r\n' +
        '1,Illness,"Mild cold, resting",false\r\n' +
        '2,Walk,"Quoted ""est.""\nsecond line",true\r\n' +
        '3,Quiet rest,,false\r\n',
    );
  });
});
