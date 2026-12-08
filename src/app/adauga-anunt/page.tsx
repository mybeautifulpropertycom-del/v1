import Link from "next/link";
import { Brand } from "@/components/brand";
import { ListingIntake } from "@/components/listing-intake";
import { SITE_NAME, socialMetadata } from "@/lib/seo";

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
      </header>
      <main className="listing-intake-main">
        <ListingIntake />
      </main>
    </div>
  );
}
