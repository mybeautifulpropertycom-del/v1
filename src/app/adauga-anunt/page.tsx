import Link from "next/link";
import { Brand } from "@/components/brand";
import { ListingIntake } from "@/components/listing-intake";
import { SITE_NAME, socialMetadata } from "@/lib/seo";
import { PLATFORM_WHATSAPP_PHONE } from "@/lib/platform-brand";

const title = "Adaugă un anunț imobiliar";
const description =
  "Adaugă detaliile și fotografiile proprietății, alege un model și publică gratuit anunțul.";

export const metadata = {
  title,
  description,
  ...socialMetadata(`${title} | ${SITE_NAME}`, description, "/adauga-anunt"),
};

export default function Page() {
  return (
    <div className="listing-intake">
      <header className="listing-intake-header">
        <Link href="/" aria-label={SITE_NAME}>
          <Brand />
        </Link>
        <a
          className="listing-intake-whatsapp"
          href={`https://wa.me/${PLATFORM_WHATSAPP_PHONE}?text=${encodeURIComponent("Bună ziua! Mă puteți ajuta să adaug un anunț imobiliar?")}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src="/images/whatsapp-mark.svg" width={18} height={18} alt="" />
          Solicită consultanță
        </a>
      </header>
      <main className="listing-intake-main">
        <ListingIntake />
      </main>
    </div>
  );
}
