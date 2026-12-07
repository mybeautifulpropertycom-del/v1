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
  const { gtag } = window as Window & { gtag?: ConversionTag };
  if (typeof gtag !== "function") return;

  try {
    gtag("event", "conversion", {
      send_to: `${GOOGLE_ADS_ID}/v30qCPv7p8cdEJfBlq9F`,
      value: 1,
      currency: "RON",
      transaction_id: `signup-${accountId}`,
    });
  } catch {
    // Registration succeeds even when the advertising tag is unavailable.
  }
}
