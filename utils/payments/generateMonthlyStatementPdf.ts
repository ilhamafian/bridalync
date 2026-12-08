import PDFDocument from "pdfkit";
import { format } from "date-fns";

import { formatRm } from "@/utils/booking/pricing";
import {
  PAYMENT_KIND_LABELS,
  type PaymentRecord,
} from "@/utils/payments";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 50;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_Y = PAGE_HEIGHT - 40;

const INK = "#1a1a1a";
const MUTED = "#6b6b6b";
const FAINT = "#9a9a9a";
const RULE = "#e6e6e6";
const RULE_STRONG = "#1a1a1a";
const WASH = "#f6f5f3";

const DATE_W = 72;
const CLIENT_W = 118;
const TYPE_W = 78;
const AMOUNT_W = 78;
const COL_GAP = 6;
const EVENT_W =
  CONTENT_WIDTH - DATE_W - CLIENT_W - TYPE_W - AMOUNT_W - COL_GAP * 4;

const COL_DATE = MARGIN;
const COL_CLIENT = COL_DATE + DATE_W + COL_GAP;
const COL_EVENT = COL_CLIENT + CLIENT_W + COL_GAP;
const COL_TYPE = COL_EVENT + EVENT_W + COL_GAP;
const COL_AMOUNT = COL_TYPE + TYPE_W + COL_GAP;

export type MonthlyStatementPdfInput = {
  businessName: string;
  stylistName: string;
  registration?: string | null;
  monthStart: Date;
  issuedAt?: Date;
  payments: PaymentRecord[];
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

function drawTableHeader(doc: PDFKit.PDFDocument, y: number) {
  doc.rect(MARGIN, y, CONTENT_WIDTH, 22).fill(WASH);
  const labelY = y + 7;
  drawLabel(doc, "Date", COL_DATE, labelY, { width: DATE_W });
  drawLabel(doc, "Client", COL_CLIENT, labelY, { width: CLIENT_W });
  drawLabel(doc, "Event", COL_EVENT, labelY, { width: EVENT_W });
  drawLabel(doc, "Payment", COL_TYPE, labelY, { width: TYPE_W });
  drawLabel(doc, "Amount", COL_AMOUNT, labelY, {
    width: AMOUNT_W,
    align: "right",
  });
  return y + 22;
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
  } = input;
  const period = format(monthStart, "MMMM yyyy");
  const totalRm = payments.reduce((sum, payment) => sum + payment.amountRm, 0);
  const registrationLine = registration?.trim() || "";

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: {
        top: MARGIN,
        left: MARGIN,
        right: MARGIN,
        bottom: PAGE_HEIGHT - (FOOTER_Y - 24),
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

    let y = MARGIN + 8;
    const bottomLimit = FOOTER_Y - 28;

    doc
      .font("Helvetica")
      .fontSize(22)
      .fillColor(INK)
      .text("STATEMENT", MARGIN + CONTENT_WIDTH * 0.5, y, {
        width: CONTENT_WIDTH * 0.5,
        align: "right",
        characterSpacing: 2,
        lineBreak: false,
      });

    doc
      .font("Helvetica-Bold")
      .fontSize(12)
      .fillColor(INK)
      .text(businessName, MARGIN, y + 4, {
        width: CONTENT_WIDTH * 0.46,
      });
    y = Math.max(doc.y, y + 28);

    if (stylistName.trim() && stylistName.trim() !== businessName.trim()) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor(MUTED)
        .text(stylistName.trim(), MARGIN, y + 2, {
          width: CONTENT_WIDTH * 0.5,
          lineBreak: false,
        });
      y += 14;
    }

    const metaX = MARGIN + CONTENT_WIDTH * 0.52;
    const metaWidth = CONTENT_WIDTH * 0.48;
    let metaY = MARGIN + 36;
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
      metaY += 16;
    }

    y = Math.max(y + 16, metaY + 6);
    drawRule(doc, y, RULE_STRONG, 1);
    y += 18;

    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(MUTED)
      .text("Revenue", MARGIN, y, { lineBreak: false });
    doc
      .font("Helvetica-Bold")
      .fontSize(18)
      .fillColor(INK)
      .text(formatRm(totalRm), MARGIN, y + 14, { lineBreak: false });
    y += 44;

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

    if (payments.length === 0) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor(MUTED)
        .text("No payments received this month.", MARGIN, y + 12, {
          width: CONTENT_WIDTH,
        });
      y = doc.y + 8;
      drawRule(doc, y, RULE, 0.5);
    }

    payments.forEach((payment, index) => {
      const dateLabel = format(new Date(payment.at), "d MMM yyyy");
      const client = payment.clientName.trim() || "-";
      const event = payment.packageName.trim() || "-";
      const kind = PAYMENT_KIND_LABELS[payment.kind];
      const amount = formatRm(payment.amountRm);

      doc.font("Helvetica").fontSize(8.5);
      const clientHeight = doc.heightOfString(client, { width: CLIENT_W });
      const eventHeight = doc.heightOfString(event, { width: EVENT_W });
      const rowHeight = Math.max(clientHeight, eventHeight, 11) + 12;

      ensureSpace(rowHeight);
      if (index % 2 === 1) {
        doc.rect(MARGIN, y, CONTENT_WIDTH, rowHeight).fill("#fafaf9");
      }

      const textY = y + 6;
      doc.font("Helvetica").fontSize(8.5).fillColor(INK);
      doc.text(dateLabel, COL_DATE, textY, { width: DATE_W, lineBreak: false });
      doc.text(client, COL_CLIENT, textY, { width: CLIENT_W });
      doc.text(event, COL_EVENT, textY, { width: EVENT_W });
      doc.text(kind, COL_TYPE, textY, { width: TYPE_W, lineBreak: false });
      doc.font("Helvetica-Bold").text(amount, COL_AMOUNT, textY, {
        width: AMOUNT_W,
        align: "right",
        lineBreak: false,
      });

      y += rowHeight;
      drawRule(doc, y, RULE, 0.5);
    });

    ensureSpace(36);
    y += 12;
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(MUTED)
      .text("Total", COL_TYPE, y, { width: TYPE_W, lineBreak: false });
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor(INK)
      .text(formatRm(totalRm), COL_AMOUNT, y - 1, {
        width: AMOUNT_W,
        align: "right",
        lineBreak: false,
      });

    const range = doc.bufferedPageRange();
    for (let page = range.start; page < range.start + range.count; page += 1) {
      doc.switchToPage(page);
      doc.page.margins.bottom = 0;
      drawRule(doc, FOOTER_Y - 16, RULE, 0.6);
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor(FAINT)
        .text(registrationLine, MARGIN, FOOTER_Y - 8, {
          width: CONTENT_WIDTH * 0.6,
          lineBreak: false,
        });
      doc.text(
        `Page ${page - range.start + 1} of ${range.count}`,
        PAGE_WIDTH - MARGIN - 140,
        FOOTER_Y - 8,
        { width: 140, align: "right", lineBreak: false }
      );
    }

    doc.end();
  });
}
