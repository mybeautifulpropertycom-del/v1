export const GOOGLE_ADS_ID = "AW-18620981399";

type ConversionTag = (
  command: "event",
  event: "conversion",
  parameters: {
    send_to: string;
    value: number;
    currency: string;
    transaction_id: string;
  },
) => void;

export function trackAccountSignup(accountId: string) {
  trackConversion("v30qCPv7p8cdEJfBlq9F", `signup-${accountId}`);
}

export function trackFirstPublication(accountId: string) {
  trackConversion("hAqJCKalrscdEJfBlq9F", `publication-${accountId}`);
}

function trackConversion(label: string, transactionId: string) {
  const { gtag } = window as Window & { gtag?: ConversionTag };
  if (typeof gtag !== "function") return;

  try {
    gtag("event", "conversion", {
      send_to: `${GOOGLE_ADS_ID}/${label}`,
      value: 1,
      currency: "RON",
      transaction_id: transactionId,
    });
  } catch {
    // Advertising tags must not interfere with the action they measure.
  }
}
