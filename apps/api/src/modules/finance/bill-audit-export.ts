import ExcelJS from 'exceljs';
import type { BillAudit } from './bill-audit';
import { decimal } from './sales-export';

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Colombo',
  dateStyle: 'short',
  timeStyle: 'medium',
});
function summary(r: BillAudit) {
  const voids = r.audit === 'voids';
  return [
    voids ? 'Voided bills' : 'Discounted bills',
    [r.salon, r.from + ' to ' + r.to, r.timezone, r.method ?? 'All methods']
      .filter(Boolean)
      .join('  /  '),
    'Cutoff ' +
      r.cutoff.toISOString() +
      '  /  Generated ' +
      r.generatedAt.toISOString(),
    voids
      ? 'By void date. Excludes product refunds.'
      : 'By sale date. Original discounts include subsequently corrected sales.',
    'Whole bills matching the payment filter. Amounts in ' + r.currency + '.',
  ];
}
export async function auditSpreadsheet(r: BillAudit) {
  const book = new ExcelJS.Workbook();
  const info = book.addWorksheet('Summary');
  info.getColumn(1).width = 105;
  for (const line of summary(r)) info.addRow([line]);
  info.addRow(['Bill count', r.count]);
  info
    .addRow([
      r.audit === 'voids' ? 'Total voided' : 'Total discounts',
      decimal(r.total),
    ])
    .getCell(2).numFmt = '#,##0.00';
  info.getColumn(2).width = 20;
  function sheet(title: string, headers: string[], widths: number[]) {
    const s = book.addWorksheet(title, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    s.addRow(headers).font = { bold: true, color: { argb: 'FF155C56' } };
    s.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: headers.length },
    };
    widths.forEach((w, i) => (s.getColumn(i + 1).width = w));
    return s;
  }
  const bills = sheet(
    'Bills',
    [
      'Receipt',
      'Posted (Colombo)',
      'Posted by',
      'Original payable',
      'Correction',
      r.audit === 'voids' ? 'Voided' : 'Discount',
    ],
    [20, 25, 38, 20, 22, 20],
  );
  const actions = sheet(
    'Actions',
    ['Receipt', 'Scope', 'Action (Colombo)', 'Operator', 'Reason', 'Amount'],
    [20, 36, 25, 38, 64, 20],
  );
  for (const item of r.items) {
    const row = bills.addRow([
      item.receipt,
      clock.format(item.postedAt),
      item.postedBy,
      decimal(item.bill),
      item.correction,
      decimal(item.amount),
    ]);
    for (const col of [4, 6]) row.getCell(col).numFmt = '#,##0.00';
    for (const a of item.actions) {
      const line = actions.addRow([
        item.receipt,
        a.scope,
        a.at ? clock.format(a.at) : '',
        a.actor,
        a.reason,
        decimal(a.amount),
      ]);
      line.getCell(6).numFmt = '#,##0.00';
      for (const col of [2, 4, 5])
        line.getCell(col).alignment = { wrapText: true };
    }
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
export async function auditPdf(r: BillAudit) {
  const { default: PDF } = await import('pdfkit');
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDF({ size: 'A4', margin: 36, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const [title, ...notes] = summary(r);
    let page = 0;
    function header() {
      doc.addPage();
      doc
        .font('Helvetica-Bold')
        .fontSize(17)
        .fillColor('#155c56')
        .text(title + '   /   ' + ++page);
      doc
        .moveDown(0.4)
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#263947')
        .text(notes.join('\n'));
      doc
        .moveDown()
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(
          r.count +
            ' bills   /   ' +
            (r.audit === 'voids' ? 'Voided ' : 'Discounts ') +
            r.total +
            ' ' +
            r.currency,
        )
        .moveDown();
    }
    header();
    if (!r.items.length) doc.text('No matching bills.');
    for (const item of r.items) {
      const heading =
        item.receipt +
        '   /   ' +
        clock.format(item.postedAt) +
        '   /   Payable ' +
        item.bill +
        '   /   ' +
        (r.audit === 'voids' ? 'Voided ' : 'Discount ') +
        item.amount +
        (item.correction ? '   /   ' + item.correction : '');
      for (const [i, a] of item.actions.entries()) {
        const detail = [
          a.scope + '   /   ' + a.amount,
          (a.at ? clock.format(a.at) + '   /   ' : '') + a.actor,
          a.reason ?? 'Reason unavailable',
        ].join('\n');
        doc.font('Helvetica').fontSize(10);
        const next =
          doc.y +
            doc.heightOfString(detail) +
            doc.heightOfString(item.postedBy) +
            64 >
          800;
        if (next) header();
        if (i === 0 || next) {
          doc
            .font('Helvetica-Bold')
            .fontSize(10)
            .fillColor('#155c56')
            .text(heading);
          doc
            .font('Helvetica')
            .fillColor('#263947')
            .text('Posted by ' + item.postedBy)
            .moveDown(0.4);
        }
        doc.font('Helvetica').fontSize(10).text(detail).moveDown(0.6);
      }
    }
    doc.end();
  });
}
