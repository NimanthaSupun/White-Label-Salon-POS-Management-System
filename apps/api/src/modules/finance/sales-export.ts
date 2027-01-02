import ExcelJS from 'exceljs';
import { type salesReport } from './sales-report';

type Report = Awaited<ReturnType<typeof salesReport>>;
export const exportLimit = 2000;
export const mime = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const headers = [
  'Colombo time',
  'Receipt',
  'Event',
  'Tax mode',
  'Tax',
  'Full amount',
  'Matched',
];
const tenderHeaders = ['Method', 'Collected', 'Refunds', 'Voids', 'Net'];
const stamp = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Colombo',
  dateStyle: 'short',
  timeStyle: 'medium',
});
function totals(r: Report) {
  return [
    ['Gross list value', r.sales.gross],
    ['Discounts', r.sales.discounts],
    ['Net tax', r.sales.tax],
    ['Net sales excluding tax', r.sales.net],
    ['Net sales plus tax', r.expected],
    ['Payment difference', r.difference],
    ['Selected net', r.selectedNet],
  ];
}
function rows(r: Report) {
  return r.items.map((i) => [
    stamp.format(i.at),
    i.receipt ?? '',
    i.kind,
    i.taxMode ?? 'NONE',
    String(i.tax ?? '0.00'),
    i.amount,
    String(i.matched ?? i.amount),
  ]);
}
const note =
  'Totals cover all methods. The filter applies to entries and selected net. Expenses and cash change are excluded.';
function localTime(d: string) {
  return new Date(d.replace(' ', 'T') + 'Z');
}
const numberFormat = '#,##0.00;[Red](#,##0.00);0.00';
export function decimal(value: string) {
  // Excel only retains 15 significant digits. Keep larger totals exact.
  return value.replace(/[^0-9]/g, '').replace(/^0+/, '').length > 15
    ? value
    : Number(value);
}
export async function spreadsheet(r: Report) {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet('Sales summary');
  const events = book.addWorksheet('Entries', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  function heading(sheet: ExcelJS.Worksheet, values: string[]) {
    const row = sheet.addRow(values);
    row.height = 23;
    row.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF155C56' },
      };
      cell.alignment = { vertical: 'middle' };
    });
  }
  summary.columns = [31, 25, 19, 19, 19].map((width) => ({ width }));
  heading(summary, ['Sales report', r.currency, r.timezone]);
  summary.addRow(['Salon', r.salon ?? '']);
  summary.mergeCells('B2:E2');
  summary.addRow(['From', localTime(r.from), 'Through', localTime(r.to)]);
  for (const [name, d] of [
    ['Generated', r.generatedAt],
    ['Cutoff', r.cutoff],
  ] as const) {
    summary.addRow([name, localTime(stamp.format(d))]).getCell(2).numFmt =
      'yyyy-mm-dd hh:mm:ss';
  }
  summary.addRow(['Receipt filter', r.method ?? 'ALL']);
  summary.addRow(['Posted receipts', r.sales.count]);
  for (const [name, value] of totals(r))
    summary.addRow([name, decimal(value)]).getCell(2).numFmt = numberFormat;
  heading(summary, tenderHeaders);
  for (const t of r.tenders) {
    const row = summary.addRow([
      t.method,
      ...[t.collections, t.refunds, t.voids, t.net].map(decimal),
    ]);
    row.eachCell((cell, n) => {
      if (n > 1) cell.numFmt = numberFormat;
    });
  }
  const foot = summary.addRow([note]);
  summary.mergeCells(foot.number, 1, foot.number, 5);
  foot.height = 36;
  foot.getCell(1).alignment = { wrapText: true };
  events.columns = [25, 22, 16, 16, 20, 20, 20].map((width) => ({ width }));
  heading(events, headers);
  events.autoFilter = 'A1:G1';
  for (const [at, receipt, kind, mode, ...amounts] of rows(r)) {
    const row = events.addRow([
      localTime(at),
      receipt,
      kind,
      mode,
      ...amounts.map(decimal),
    ]);
    row.getCell(1).numFmt = 'yyyy-mm-dd hh:mm:ss';
    for (const col of [5, 6, 7]) row.getCell(col).numFmt = numberFormat;
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export async function pdf(r: Report): Promise<Buffer> {
  const { default: PDFDocument } = await import('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 32,
      info: { Title: 'Sales report' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    let y = 0,
      page = 0;
    function header() {
      if (page++) doc.addPage();
      doc
        .fillColor('#155c56')
        .font('Helvetica-Bold')
        .fontSize(19)
        .text('Sales report', 32, 27);
      doc.fontSize(10).text('Page ' + page, 734, 31);
      doc.fontSize(11).text(r.salon ?? '', 32, 54, {
        width: 770,
        height: 28,
        ellipsis: true,
      });
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#263947')
        .text(
          [
            r.from + ' to ' + r.to,
            r.currency,
            r.timezone,
            'Generated ' + stamp.format(r.generatedAt),
            'Cutoff ' + stamp.format(r.cutoff),
          ].join('   |   '),
          32,
          85,
        );
      y = 106;
    }
    function line(
      values: string[],
      widths: number[],
      numeric: number,
      heading = false,
    ) {
      let x = 32;
      doc.rect(x, y, 776, 19).fill(heading ? '#155c56' : '#f2f6f5');
      doc
        .fillColor(heading ? 'white' : '#16313a')
        .font(heading ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9);
      values.forEach((value, i) => {
        doc.text(value, x + 5, y + 5, {
          width: widths[i] - 10,
          align: i >= numeric ? 'right' : 'left',
          lineBreak: false,
        });
        x += widths[i];
      });
      y += 21;
    }
    header();
    doc
      .fontSize(11)
      .text('All methods   /   ' + r.sales.count + ' posted receipts', 32, y);
    y += 19;
    const widths = [175, 150, 150, 150, 151];
    line(tenderHeaders, widths, 1, true);
    for (const t of r.tenders)
      line([t.method, t.collections, t.refunds, t.voids, t.net], widths, 1);
    y += 7;
    const figures = totals(r);
    for (let i = 0; i < figures.length; i += 2) {
      const [name, value] = figures[i];
      const [other, amount] = figures[i + 1] ?? ['', ''];
      line([name, value, other, amount], [210, 150, 266, 150], 4);
    }
    doc.fontSize(9).text(note, 32, y + 6);
    y += 29;
    const sizes = [120, 120, 64, 82, 120, 135, 135];
    function table() {
      doc
        .fontSize(11)
        .text('Receipts and corrections   /   ' + (r.method ?? 'ALL'), 32, y);
      y += 17;
      line(headers, sizes, 4, true);
    }
    table();
    for (const row of rows(r)) {
      if (y > 530) {
        header();
        table();
      }
      line(row, sizes, 4);
    }
    if (!r.items.length) doc.text('No matching entries', 32, y + 5);
    doc.end();
  });
}
