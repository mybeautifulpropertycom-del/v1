import { safePhone } from "./model";

export function whatsappPhoneNumber(phone: string) {
  if (!/^\s*\+?[\d\s().-]+$/u.test(phone)) return null;
  const dial = safePhone(phone);
  const number = /^0[1-9]\d{8}$/u.test(dial)
    ? `40${dial.slice(1)}`
    : dial.replace(/^(?:\+|00)/u, "");
  return /^[1-9]\d{7,14}$/u.test(number) ? number : null;
}
