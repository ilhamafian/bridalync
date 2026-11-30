import PDFDocument from "pdfkit";

import type { BookingTermsDocument } from "@/utils/resources/bookingTerms";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 56;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const FOOTER_Y = PAGE_HEIGHT - 42;
const BOTTOM = FOOTER_Y - 20;

const INK = "#1c1412";
const MUTED = "#5c4a46";
const RULE = "#c9b8b2";
const ACCENT = "#961b45";

const BODY = 11;
const LINE_GAP = 3;

export function generateBookingTermsPdf(
  document: BookingTermsDocument,
  logoPng: Buffer | null
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 64 },
      bufferPages: true,
      info: {
        Title: document.title,
        Author: document.businessName,
      },
    });

    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    let y = MARGIN;
    const logoSize = 68;
    const hasLogo = Boolean(logoPng);
    const textWidth = hasLogo ? CONTENT_WIDTH - logoSize - 18 : CONTENT_WIDTH;

    if (logoPng) {
      try {
        doc.image(logoPng, PAGE_WIDTH - MARGIN - logoSize, MARGIN, {
          fit: [logoSize, logoSize],
        });
      } catch (error) {
        console.error("Failed to draw booking terms logo:", error);
      }
    }

    doc
      .font("Times-Bold")
      .fontSize(16)
      .fillColor(INK)
      .text(document.businessName, MARGIN, MARGIN, {
        width: textWidth,
      });
    y = doc.y;

    if (document.registration) {
      doc
        .font("Times-Roman")
        .fontSize(10)
        .fillColor(MUTED)
        .text(document.registration, MARGIN, y + 2, { width: textWidth });
      y = doc.y;
    }

    y = Math.max(y, hasLogo ? MARGIN + logoSize : y) + 12;
    doc
      .moveTo(MARGIN, y)
      .lineTo(PAGE_WIDTH - MARGIN, y)
      .strokeColor(ACCENT)
      .lineWidth(1.25)
      .stroke();
    y += 18;

    const drawBlock = (
      text: string,
      options: {
        font: string;
        size: number;
        color?: string;
        gapAfter: number;
        keepWithNext?: number;
      }
    ) => {
      doc.font(options.font).fontSize(options.size);
      const height = doc.heightOfString(text, {
        width: CONTENT_WIDTH,
        lineGap: LINE_GAP,
      });
      const needed = height + (options.keepWithNext ?? 0);
      if (y + needed > BOTTOM) {
        doc.addPage();
        y = MARGIN;
      }
      doc.fillColor(options.color ?? INK).text(text, MARGIN, y, {
        width: CONTENT_WIDTH,
        lineGap: LINE_GAP,
      });
      y = doc.y + options.gapAfter;
    };

    drawBlock(document.title, {
      font: "Times-Bold",
      size: 13,
      gapAfter: 14,
    });
    drawBlock(document.intro, {
      font: "Times-Roman",
      size: BODY,
      gapAfter: 16,
    });

    document.clauses.forEach((clause, index) => {
      const heading = `${index + 1}. ${clause.title}`;
      const first = clause.paragraphs[0] ?? "";
      doc.font("Times-Bold").fontSize(12);
      const headingHeight = doc.heightOfString(heading, {
        width: CONTENT_WIDTH,
        lineGap: LINE_GAP,
      });
      doc.font("Times-Roman").fontSize(BODY);
      const firstHeight = first
        ? doc.heightOfString(first, { width: CONTENT_WIDTH, lineGap: LINE_GAP })
        : 0;
      if (y + headingHeight + 6 + firstHeight > BOTTOM) {
        doc.addPage();
        y = MARGIN;
      }

      drawBlock(heading, { font: "Times-Bold", size: 12, gapAfter: 6 });
      clause.paragraphs.forEach((paragraph, paragraphIndex) => {
        const last = paragraphIndex === clause.paragraphs.length - 1;
        drawBlock(paragraph, {
          font: "Times-Roman",
          size: BODY,
          gapAfter: last ? 14 : 8,
        });
      });
    });

    const range = doc.bufferedPageRange();
    const pageCount = range.count;
    for (let page = 0; page < pageCount; page += 1) {
      doc.switchToPage(range.start + page);
      doc.page.margins.bottom = 0;
      doc
        .moveTo(MARGIN, FOOTER_Y - 10)
        .lineTo(PAGE_WIDTH - MARGIN, FOOTER_Y - 10)
        .strokeColor(RULE)
        .lineWidth(0.6)
        .stroke();
      doc
        .font("Times-Roman")
        .fontSize(9)
        .fillColor(MUTED)
        .text(
          `${document.businessName}  ·  ${page + 1} of ${pageCount}`,
          MARGIN,
          FOOTER_Y,
          { width: CONTENT_WIDTH, align: "center", lineBreak: false }
        );
    }

    doc.end();
  });
}
