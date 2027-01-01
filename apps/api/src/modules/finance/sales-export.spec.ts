import ExcelJS from 'exceljs';
import { spreadsheet } from './sales-export';

it('keeps spreadsheet text literal, dates local and large totals exact', async () => {
  const time = new Date('2026-12-28T18:31:00Z');
  const file = await spreadsheet({
    salon: '=1+1',
    currency: 'LKR',
    timezone: 'Asia/Colombo',
    from: '2026-12-29',
    to: '2026-12-29',
    generatedAt: time,
    cutoff: time,
    method: null,
    page: 1,
    hasNext: false,
    sales: {
      count: 1,
      gross: '99999999999999.99',
      net: '75.25',
      tax: '0.00',
      discounts: '0.00',
    },
    expected: '75.25',
    difference: '0.00',
    selectedNet: '75.25',
    tenders: [],
    items: [
      {
        at: time,
        saleId: 'sale',
        reversalId: null,
        kind: 'SALE',
        amount: '75.25',
        receipt: 'POS-000001',
        matched: '75.25',
        tax: '0.00',
        taxMode: 'NONE',
      },
    ],
  });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Uint8Array.from(file).buffer);
  const [summary, events] = book.worksheets;
  expect(summary.getCell('B2').value).toBe('=1+1');
  expect(summary.getCell('B8').value).toBe('99999999999999.99');
  expect(events.getCell('A2').value).toEqual(new Date('2026-12-29T00:01:00Z'));
  expect(events.getCell('G2').value).toBe(75.25);
});
