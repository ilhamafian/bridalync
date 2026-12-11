import { toWhatsAppNumber } from "@/utils/booking/messages";

export type WhatsAppUrlButton = {
  index: number;
  /** Dynamic suffix appended to the template's website URL. */
  text: string;
};

type SendTemplateInput = {
  countryCode?: string | null;
  mobile?: string | null;
  template: string;
  /** Must match the language the template was approved in; defaults to `WHATSAPP_TEMPLATE_LANGUAGE` / `en`. */
  language?: string;
  body: string[];
  urlButton?: WhatsAppUrlButton;
};

function graphVersion() {
  return process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v22.0";
}

function templateLanguage() {
  return process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "en";
}

/** WhatsApp rejects empty values, newlines, tabs, and 5+ spaces in a row. */
export function sanitizeTemplateParam(value: string) {
  const cleaned = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {5,}/g, "    ")
    .trim();
  return cleaned || "-";
}

const ENGLISH_LANGUAGE_FALLBACKS = ["en", "en_US", "en_GB"] as const;

function candidateLanguages(primary: string): string[] {
  const candidates = [primary];
  if (
    ENGLISH_LANGUAGE_FALLBACKS.includes(
      primary as (typeof ENGLISH_LANGUAGE_FALLBACKS)[number]
    )
  ) {
    for (const code of ENGLISH_LANGUAGE_FALLBACKS) {
      if (!candidates.includes(code)) {
        candidates.push(code);
      }
    }
  }
  return candidates;
}

function isMissingTemplateTranslationError(status: number, detail: string) {
  if (status !== 404 && status !== 400) return false;
  try {
    const parsed = JSON.parse(detail) as { error?: { code?: number } };
    return parsed.error?.code === 132001;
  } catch {
    return detail.includes("132001");
  }
}

/**
 * Sends an approved Cloud API template. Skips (and logs) when the token,
 * phone number id, or client number is missing.
 */
export async function sendWhatsAppTemplate(input: SendTemplateInput) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) {
    console.warn(
      `[whatsapp] Skipping ${input.template} — WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID is not set`
    );
    return;
  }

  const countryCode = input.countryCode?.trim() ?? "";
  const mobile = input.mobile?.trim() ?? "";
  if (!countryCode || !mobile) {
    console.warn(`[whatsapp] Skipping ${input.template} — client has no phone`);
    return;
  }

  const to = toWhatsAppNumber(countryCode, mobile);
  if (!to) {
    console.warn(`[whatsapp] Skipping ${input.template} — client has no phone`);
    return;
  }

  const components: Array<Record<string, unknown>> = [
    {
      type: "body",
      parameters: input.body.map((text) => ({
        type: "text",
        text: sanitizeTemplateParam(text),
      })),
    },
  ];

  if (input.urlButton) {
    components.push({
      type: "button",
      sub_type: "url",
      index: String(input.urlButton.index),
      parameters: [
        {
          type: "text",
          text: sanitizeTemplateParam(input.urlButton.text),
        },
      ],
    });
  }

  const languages = candidateLanguages(input.language ?? templateLanguage());
  const url = `https://graph.facebook.com/${graphVersion()}/${phoneNumberId}/messages`;

  for (let i = 0; i < languages.length; i += 1) {
    const code = languages[i];
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "template",
        template: {
          name: input.template,
          language: { code },
          components,
        },
      }),
    });

    if (response.ok) return;

    const detail = await response.text();
    const hasNext = i < languages.length - 1;
    if (hasNext && isMissingTemplateTranslationError(response.status, detail)) {
      continue;
    }

    throw new Error(
      `[whatsapp] ${input.template} failed (${response.status}): ${detail}`
    );
  }
}
