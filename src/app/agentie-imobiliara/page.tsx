import { Auth } from "@/components/auth";
import { agencySignupPath } from "@/lib/agency-registration";
import { SITE_NAME, socialMetadata } from "@/lib/seo";

const title = "Înscriere agenție imobiliară";
const description =
  "Creează un cont White Label pentru agenția ta și prezintă proprietățile sub sigla agenției.";

export const metadata = {
  title,
  description,
  robots: { index: false },
  ...socialMetadata(`${title} | ${SITE_NAME}`, description, agencySignupPath),
};

export default function Page() {
  return <Auth initialMode="signup" registration="agency" />;
}
