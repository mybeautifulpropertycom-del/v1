import Link from "next/link";
import { ArrowUpRight, Film } from "lucide-react";
import { PropertyImage } from "./property-image";

export function PropertyFilmPreview({
  images,
  upgradeHref,
  onUpgrade,
}: {
  images: string[];
  upgradeHref?: string;
  onUpgrade?: () => void;
}) {
  const image = images[1] || images[0];
  return (
    <div className="estate-film-preview">
      {image && <PropertyImage src={image} alt="" loading="lazy" />}
      <div>
        <Film size={30} strokeWidth={1} />
        <span>PROPRIETATEA TA PRINDE VIAȚĂ</span>
        <h3>
          O poveste care merită <em>văzută.</em>
        </h3>
        <p>Filmul proprietății va apărea aici când este gata.</p>
        <small>
          Previzualizarea secțiunii video · Nu a fost generat încă niciun film
        </small>
      </div>
      <footer className="estate-film-mark estate-film-footer">
        <span>FILMUL PROPRIETĂȚII</span>
        {onUpgrade ? (
          <button
            type="button"
            className="estate-film-upgrade"
            onClick={onUpgrade}
          >
            Publică cu video <ArrowUpRight size={16} />
          </button>
        ) : upgradeHref ? (
          <Link className="estate-film-upgrade" href={upgradeHref}>
            Publică cu video <ArrowUpRight size={16} />
          </Link>
        ) : null}
      </footer>
    </div>
  );
}
