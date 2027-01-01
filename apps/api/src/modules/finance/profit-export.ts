import ExcelJS from 'exceljs';
import type { Profit } from './profit';
const heading = (r: Profit) => [
  r.salon + ' / Operating result',
  r.from + ' - ' + r.to + ' / ' + r.timezone + ' / ' + r.currency,
  'Generated ' + r.generatedAt,
];
export async function profitSheet(report: Profit) {
  const book = new ExcelJS.Workbook();
  for (const [index, section] of report.sections.entries()) {
    const sheet = book.addWorksheet(section.title, {
      views: [{ state: 'frozen', ySplit: 4 }],
    });
    section.columns.forEach((_, i) => {
      sheet.getColumn(i + 1).width =
        section.columns.length === 2 ? 48 : i === 1 ? 44 : 24;
    });
    for (const text of heading(report)) {
      const row = sheet.addRow([text]);
      sheet.mergeCells(row.number, 1, row.number, section.columns.length);
    }
    const header = sheet.addRow(section.columns);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF155C56' },
    };
    for (const values of section.rows) {
      const row = sheet.addRow(
        values.map((v, i) => {
          if (
            i === 0 ||
            (section.title === 'Item contribution' && i === 1) ||
            !/^[-]?\d+(\.\d+)?$/.test(v) ||
            v.replace(/\D/g, '').length > 15
          )
            return v;
          return Number(v);
        }),
      );
      row.eachCell((cell, i) => {
        if (typeof cell.value === 'number') cell.numFmt = '#,##0.00####';
        else if (i < 3) cell.alignment = { wrapText: true };
      });
    }
    if (!index) {
      sheet.addRow([]);
      for (const note of [...report.warnings, ...report.notes]) {
        const row = sheet.addRow([note]);
        sheet.mergeCells(row.number, 1, row.number, 2);
        row.height = 48;
        row.getCell(1).alignment = { wrapText: true };
      }
    }
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
export async function profitPdf(report: Profit) {
  const { default: PDF } = await import('pdfkit');
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDF({
      size: 'A4',
      layout: 'landscape',
      margin: 30,
      autoFirstPage: false,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    let y = 0;
    function page() {
      doc.addPage();
      doc
        .fillColor('#155c56')
        .font('Helvetica-Bold')
        .fontSize(15)
        .text(heading(report)[0], 32, 27, { width: 770 });
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#304443')
        .text(heading(report).slice(1).join('   /   '));
      y = doc.y + 16;
    }
    page();
    for (const note of [...report.warnings, ...report.notes]) {
      if (y > 510) page();
      doc
        .fillColor(report.warnings.includes(note) ? '#9a411c' : '#304443')
        .text(note, 32, y, { width: 770 });
      y = doc.y + 6;
    }
    for (const section of report.sections) {
      const widths =
        section.columns.length === 7
          ? [63, 180, 95, 104, 112, 102, 117]
          : section.columns.length === 3
            ? [390, 220, 160]
            : [490, 280];
      function draw(values: string[], header = false) {
        doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
        const h =
          Math.max(
            ...values.map((v, i) =>
              doc.heightOfString(v, { width: widths[i] - 8 }),
            ),
          ) + 10;
        if (y + h > 552) {
          page();
          title();
          doc.font('Helvetica').fontSize(9);
        }
        let x = 32;
        if (header) doc.rect(x, y, 774, h).fill('#e1efea');
        doc.fillColor('#203c39');
        values.forEach((v, i) => {
          doc.text(v, x + 3, y + 4, {
            width: widths[i] - 8,
            align:
              i === 0 || (widths.length === 7 && i === 1) ? 'left' : 'right',
          });
          x += widths[i];
        });
        y += h;
      }
      function title() {
        doc
          .font('Helvetica-Bold')
          .fontSize(12)
          .fillColor('#155c56')
          .text(section.title, 32, y + 5);
        y += 24;
        draw(section.columns, true);
      }
      if (y > 475) page();
      title();
      for (const row of section.rows) draw(row);
      y += 10;
    }
    doc.end();
  });
}
