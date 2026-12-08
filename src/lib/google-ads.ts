export const GOOGLE_ADS_ID = "AW-18620981399";

type ConversionParameters = {
  send_to: string;
  value?: number;
  currency?: string;
  transaction_id?: string;
};

type ConversionTag = (
  command: "event",
  event: "conversion",
  parameters: ConversionParameters,
) => void;

const propertyContactClick = {
  send_to: `${GOOGLE_ADS_ID}/_KiQCJGg08cdEJfBlq9F`,
  value: 1,
  currency: "RON",
};

const propertyInquiryConversion = {
  send_to:
    process.env.NEXT_PUBLIC_GOOGLE_ADS_PROPERTY_INQUIRY?.trim() ||
    `${GOOGLE_ADS_ID}/kLjmCPm80scdEJfBlq9F`,
  value: 1,
  currency: "RON",
};

const propertyContactConversions = {
  inquiry: propertyInquiryConversion,
  viewing: propertyInquiryConversion,
  phone: {
    ...propertyContactClick,
    send_to:
      process.env.NEXT_PUBLIC_GOOGLE_ADS_PROPERTY_PHONE?.trim() ||
      propertyContactClick.send_to,
  },
  whatsapp: {
    ...propertyContactClick,
    send_to:
      process.env.NEXT_PUBLIC_GOOGLE_ADS_PROPERTY_WHATSAPP?.trim() ||
      propertyContactClick.send_to,
  },
};

export type PropertyContactAction = keyof typeof propertyContactConversions;

export function trackPropertyContact(action: PropertyContactAction) {
  const conversion = propertyContactConversions[action];
  const destination = conversion.send_to?.trim();
  if (!destination?.startsWith(`${GOOGLE_ADS_ID}/`)) return;
  sendConversion({ ...conversion, send_to: destination });
}

export function trackAccountSignup(accountId: string) {
  trackConversion("v30qCPv7p8cdEJfBlq9F", `signup-${accountId}`);
}

export function trackFirstPublication(accountId: string) {
  trackConversion("hAqJCKalrscdEJfBlq9F", `publication-${accountId}`);
}

function trackConversion(label: string, transactionId: string) {
  sendConversion({
    send_to: `${GOOGLE_ADS_ID}/${label}`,
    value: 1,
    currency: "RON",
    transaction_id: transactionId,
  });
}

function sendConversion(parameters: ConversionParameters) {
  const { gtag } = window as Window & { gtag?: ConversionTag };
  if (typeof gtag !== "function") return;

  try {
    gtag("event", "conversion", parameters);
  } catch {
    // Advertising tags must not interfere with the action they measure.
  }
}
