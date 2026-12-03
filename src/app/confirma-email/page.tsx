import { ConfirmEmail } from "@/components/confirm-email";

export const metadata = {
  title: "Confirmă adresa de e-mail",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <ConfirmEmail />;
}
