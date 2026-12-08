import PDFDocument from "pdfkit";
import { format } from "date-fns";

import { formatRm } from "@/utils/booking/pricing";
import type { PaymentRecord, StatementRow } from "@/utils/payments";

const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;
const MARGIN = 28;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_Y = PAGE_HEIGHT - 32;

const INK = "#1a1a1a";
const MUTED = "#6b6b6b";
const FAINT = "#9a9a9a";
const RULE = "#e6e6e6";
const RULE_STRONG = "#1a1a1a";
const WASH = "#f6f5f3";

const GAP = 6;
const NAME_W = 108;
const CLIENT_W = 88;
const DEPOSIT_W = 66;
const EVENT_DATE_W = 78;
const BALANCE_W = 78;
const TOTAL_W = 64;
const FIXED_W =
  NAME_W + CLIENT_W + DEPOSIT_W + EVENT_DATE_W + BALANCE_W + TOTAL_W;
const FLEX_W = CONTENT_WIDTH - FIXED_W - GAP * 7;
const EVENT_W = Math.round(FLEX_W * 0.52);
const ADDON_W = FLEX_W - EVENT_W;

type Column = {
  label: string;
  x: number;
  width: number;
  align?: "left" | "right";
};

const COLUMNS: Column[] = [
  { label: "Name", x: MARGIN, width: NAME_W },
  { label: "Client no.", x: 0, width: CLIENT_W },
  { label: "Deposit date", x: 0, width: DEPOSIT_W },
  { label: "Event date", x: 0, width: EVENT_DATE_W },
  { label: "Event type", x: 0, width: EVENT_W },
  { label: "Add-on", x: 0, width: ADDON_W },
  { label: "Balance payment", x: 0, width: BALANCE_W, align: "right" },
  { label: "Total", x: 0, width: TOTAL_W, align: "right" },
];

let cursor = MARGIN;
for (const column of COLUMNS) {
  column.x = cursor;
  cursor += column.width + GAP;
}

const CELL = 7.5;
const HEADER = 6.5;

export type MonthlyStatementPdfInput = {
  businessName: string;
  stylistName: string;
  registration?: string | null;
  monthStart: Date;
  issuedAt?: Date;
  payments: PaymentRecord[];
  rows: StatementRow[];
};

function drawRule(
  doc: PDFKit.PDFDocument,
  y: number,
  color = RULE,
  width = 0.75
) {
  doc
    .strokeColor(color)
    .lineWidth(width)
    .moveTo(MARGIN, y)
    .lineTo(PAGE_WIDTH - MARGIN, y)
    .stroke();
}

function drawLabel(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  opts?: { width?: number; align?: "left" | "right" }
) {
  doc
    .font("Helvetica")
    .fontSize(7.5)
    .fillColor(FAINT)
    .text(text.toUpperCase(), x, y, {
      width: opts?.width,
      align: opts?.align,
      characterSpacing: 0.8,
      lineBreak: false,
    });
}

function formatDay(value: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return format(date, "d MMM yyyy");
}

function money(amount: number | null) {
  return amount == null ? "-" : formatRm(amount);
}

function rowValues(row: StatementRow): string[] {
  return [
    row.name || "-",
    row.clientNo || "-",
    formatDay(row.depositAt),
    row.eventDates.length > 0 ? row.eventDates.join("\n") : "-",
    row.eventType || "-",
    row.addOns || "-",
    money(row.balancePaymentRm),
    formatRm(row.totalRm),
  ];
}

function drawTableHeader(doc: PDFKit.PDFDocument, y: number) {
  doc.rect(MARGIN, y, CONTENT_WIDTH, 18).fill(WASH);
  for (const column of COLUMNS) {
    doc
      .font("Helvetica")
      .fontSize(HEADER)
      .fillColor(FAINT)
      .text(column.label.toUpperCase(), column.x, y + 5, {
        width: column.width,
        align: column.align,
        lineBreak: false,
      });
  }
  return y + 18;
}

export function monthlyStatementFilename(monthStart: Date) {
  return `statement-${format(monthStart, "yyyy-MM")}.pdf`;
}

export function generateMonthlyStatementPdf(
  input: MonthlyStatementPdfInput
): Promise<Buffer> {
  const {
    businessName,
    stylistName,
    registration,
    monthStart,
    issuedAt = new Date(),
    payments,
    rows,
  } = input;
  const period = format(monthStart, "MMMM yyyy");
  const revenueRm = payments.reduce((sum, payment) => sum + payment.amountRm, 0);
  const bookingsTotalRm = rows.reduce((sum, row) => sum + row.totalRm, 0);
  const registrationLine = registration?.trim() || "";
  const totalColumn = COLUMNS[COLUMNS.length - 1];
  const balanceColumn = COLUMNS[COLUMNS.length - 2];

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margins: {
        top: MARGIN,
        left: MARGIN,
        right: MARGIN,
        bottom: PAGE_HEIGHT - (FOOTER_Y - 18),
      },
      bufferPages: true,
      info: {
        Title: `Statement ${period}`,
        Author: businessName,
        Subject: `Monthly statement for ${period}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.rect(0, 0, PAGE_WIDTH, 6).fill(INK);

    let y = MARGIN + 6;
    const bottomLimit = FOOTER_Y - 22;

    doc
      .font("Helvetica")
      .fontSize(20)
      .fillColor(INK)
      .text("STATEMENT", MARGIN + CONTENT_WIDTH * 0.55, y, {
        width: CONTENT_WIDTH * 0.45,
        align: "right",
        characterSpacing: 2,
        lineBreak: false,
      });

    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .fillColor(INK)
      .text(businessName, MARGIN, y + 2, {
        width: CONTENT_WIDTH * 0.5,
      });
    y = Math.max(doc.y, y + 22);

    if (stylistName.trim() && stylistName.trim() !== businessName.trim()) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor(MUTED)
        .text(stylistName.trim(), MARGIN, y + 2, {
          width: CONTENT_WIDTH * 0.5,
          lineBreak: false,
        });
      y += 13;
    }

    const metaX = MARGIN + CONTENT_WIDTH * 0.62;
    const metaWidth = CONTENT_WIDTH * 0.38;
    let metaY = MARGIN + 28;
    for (const [label, value] of [
      ["Period", period],
      ["Issued", format(issuedAt, "d MMM yyyy")],
      ["Payments", String(payments.length)],
    ] as const) {
      drawLabel(doc, label, metaX, metaY, { width: metaWidth * 0.4 });
      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor(INK)
        .text(value, metaX + metaWidth * 0.42, metaY - 1, {
          width: metaWidth * 0.58,
          align: "right",
          lineBreak: false,
        });
      metaY += 15;
    }

    y = Math.max(y + 12, metaY + 4);
    drawRule(doc, y, RULE_STRONG, 1);
    y += 14;

    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(MUTED)
      .text("Revenue", MARGIN, y, { lineBreak: false });
    doc
      .font("Helvetica-Bold")
      .fontSize(16)
      .fillColor(INK)
      .text(formatRm(revenueRm), MARGIN, y + 12, { lineBreak: false });
    y += 36;

    const newPage = () => {
      doc.addPage();
      doc.rect(0, 0, PAGE_WIDTH, 6).fill(INK);
      y = MARGIN;
      y = drawTableHeader(doc, y);
    };

    const ensureSpace = (height: number) => {
      if (y + height <= bottomLimit) return;
      newPage();
    };

    y = drawTableHeader(doc, y);

    if (rows.length === 0) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor(MUTED)
        .text("No payments received this month.", MARGIN, y + 10, {
          width: CONTENT_WIDTH,
        });
      y = doc.y + 6;
      drawRule(doc, y, RULE, 0.5);
    }

    rows.forEach((row, index) => {
      const values = rowValues(row);
      doc.font("Helvetica").fontSize(CELL);
      let textHeight = 10;
      values.forEach((value, columnIndex) => {
        const column = COLUMNS[columnIndex];
        if (column.align === "right") return;
        textHeight = Math.max(
          textHeight,
          doc.heightOfString(value, { width: column.width })
        );
      });
      const rowHeight = textHeight + 8;

      ensureSpace(rowHeight);
      if (index % 2 === 1) {
        doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight).fill("#fafaf9");
      }

      const textY = y + 4;
      values.forEach((value, columnIndex) => {
        const column = COLUMNS[columnIndex];
        const bold = columnIndex === values.length - 1;
        doc
          .font(bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(CELL)
          .fillColor(INK)
          .text(value, column.x, textY, {
            width: column.width,
            align: column.align,
            lineBreak: column.align !== "right",
          });
      });

      y += rowHeight;
      drawRule(doc, y, RULE, 0.5);
    });

    ensureSpace(28);
    y += 8;
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(MUTED)
      .text("Total", balanceColumn.x, y, {
        width: balanceColumn.width,
        align: "right",
        lineBreak: false,
      });
    doc
      .font("Helvetica-Bold")
      .fontSize(9)
      .fillColor(INK)
      .text(formatRm(bookingsTotalRm), totalColumn.x, y - 1, {
        width: totalColumn.width,
        align: "right",
        lineBreak: false,
      });

    const range = doc.bufferedPageRange();
    for (let page = range.start; page < range.start + range.count; page += 1) {
      doc.switchToPage(page);
      doc.page.margins.bottom = 0;
      drawRule(doc, FOOTER_Y - 14, RULE, 0.6);
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor(FAINT)
        .text(registrationLine, MARGIN, FOOTER_Y - 6, {
          width: CONTENT_WIDTH * 0.6,
          lineBreak: false,
        });
      doc.text(
        `Page ${page - range.start + 1} of ${range.count}`,
        PAGE_WIDTH - MARGIN - 140,
        FOOTER_Y - 6,
        { width: 140, align: "right", lineBreak: false }
      );
    }

    doc.end();
  });
}
