import ExcelJS from 'exceljs';
import type { CommissionsService } from './commissions.service';
import { decimal } from '../finance/sales-export';

type Statement = Awaited<ReturnType<CommissionsService['report']>>;
const local = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Colombo',
  dateStyle: 'short',
  timeStyle: 'medium',
});
function lines(report: Statement) {
  const codes = new Map(report.staff.map((s) => [s.id, s.employeeCode]));
  return report.items.map((e) => ({
    date: local.format(e.occurredAt),
    receipt: e.receipt ?? '',
    event: e.correction ?? 'SALE',
    staff: e.staffName ?? 'Unassigned',
    code: e.staffId ? (codes.get(e.staffId) ?? '') : '',
    channel: e.channel,
    item: e.item,
    quantity: e.quantity.toString(),
    basis: e.basis,
    commission: e.amount,
    decision: e.decision,
    rule: e.rule
      ? e.rule.label +
        ' / ' +
        e.rule.rate.toString() +
        (e.rule.method === 'PERCENT' ? '%' : ' LKR per unit')
      : '',
  }));
}
export async function commissionSheet(report: Statement) {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet('Earnings');
  summary.getColumn(1).width = 28;
  summary.getColumn(2).width = 52;
  summary.addRows([
    ['Staff', report.selected],
    ['From', report.from],
    ['Through', report.to],
    ['Cutoff (UTC)', report.cutoff.toISOString()],
    ['Exceptions', report.exceptions],
  ]);
  for (const [key, value] of Object.entries(report.earnings)) {
    summary.addRow([key + ' (LKR)', decimal(value)]).getCell(2).numFmt =
      '#,##0.00';
  }
  const sheet = book.addWorksheet('Commission history', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.addRow([
    'Time (Colombo)',
    'Receipt',
    'Event',
    'Staff',
    'Employee code',
    'Channel',
    'Item',
    'Quantity',
    'Eligible (LKR)',
    'Commission (LKR)',
    'Decision',
    'Rule',
  ]).font = { bold: true };
  sheet.autoFilter = 'A1:L1';
  [24, 18, 16, 32, 21, 14, 36, 14, 20, 22, 24, 38].forEach(
    (width, i) => (sheet.getColumn(i + 1).width = width),
  );
  for (const l of lines(report)) {
    const row = sheet.addRow([
      l.date,
      l.receipt,
      l.event,
      l.staff,
      l.code,
      l.channel,
      l.item,
      decimal(l.quantity),
      decimal(l.basis),
      decimal(l.commission),
      l.decision,
      l.rule,
    ]);
    for (const col of [9, 10]) row.getCell(col).numFmt = '#,##0.00';
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
export async function commissionPdf(report: Statement) {
  const { default: PDF } = await import('pdfkit');
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDF({ size: 'A4', margin: 36, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    let page = 0;
    function header() {
      const e = report.earnings;
      doc
        .addPage()
        .font('Helvetica-Bold')
        .fontSize(16)
        .fillColor('#155c56')
        .text('Commission statement   /   ' + ++page);
      doc.moveDown(0.4).fontSize(11).text(report.selected);
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#263947')
        .text(
          report.from +
            ' to ' +
            report.to +
            '   /   Colombo time   /   Cutoff ' +
            report.cutoff.toISOString(),
        );
      doc
        .moveDown(0.5)
        .text(
          'LKR   /   Services ' +
            e.service +
            '   /   Retail ' +
            e.retail +
            '   /   Corrections ' +
            e.corrections +
            '   /   Net ' +
            e.net,
        );
      doc.text('Exceptions ' + report.exceptions).moveDown();
    }
    header();
    if (!report.items.length) doc.text('No matching entries.');
    for (const l of lines(report)) {
      const detail =
        [l.date, l.receipt, l.event, l.channel].join('   /   ') +
        '\n' +
        l.item +
        ' x ' +
        l.quantity +
        '   /   Eligible ' +
        l.basis +
        '   /   Commission ' +
        l.commission +
        '\n' +
        l.decision +
        '   ' +
        l.rule;
      const title = l.staff + '   ' + l.code;
      if (
        doc.y +
          doc.font('Helvetica-Bold').heightOfString(title) +
          doc.font('Helvetica').heightOfString(detail) +
          18 >
        800
      )
        header();
      doc
        .font('Helvetica-Bold')
        .text(title)
        .font('Helvetica')
        .text(detail)
        .moveDown(0.7);
    }
    doc.end();
  });
}
