"use client";
import { useId, useState } from "react";
import {
  publicationPackages,
  type PublicationPackage,
} from "@/lib/publication-packages";
import { PropertyEditorDialog } from "./property-editor-dialog";

export function PublicationPackagePicker({
  value,
  onChange,
  administrator = false,
  locked = false,
  disabled = false,
  editorHeadingId,
}: {
  value: PublicationPackage;
  onChange: (value: PublicationPackage) => void;
  administrator?: boolean;
  locked?: boolean;
  disabled?: boolean;
  editorHeadingId?: string;
}) {
  const [exampleOpen, setExampleOpen] = useState(false);
  const packageId = useId();
  return (
    <fieldset
      className={
        editorHeadingId
          ? "publication-packages publication-packages-editor"
          : "publication-packages"
      }
      disabled={disabled}
      aria-labelledby={editorHeadingId}
    >
      {!editorHeadingId && <legend>Alege varianta de publicare</legend>}
      <div className="publication-package-options">
        {(["photos", "video"] as const).map((id) => {
          const offer = publicationPackages[id];
          const priceId = `${packageId}-${id}-price`;
          const recommendationId =
            editorHeadingId && offer.includesVideo
              ? `${packageId}-${id}-recommendation`
              : undefined;
          const price =
            administrator || offer.price === 0 ? (
              "Gratuit"
            ) : (
              <>
                {offer.price} <small>RON</small>
              </>
            );
          const terms = administrator
            ? offer.includesVideo
              ? "Generarea videoclipului folosește credite API."
              : "Fără generare video și fără consum de credite video."
            : offer.price === 0
              ? "Publicare gratuită · Fără card"
              : "Plată unică · Fără abonament";
          return (
            <div
              className="publication-package"
              key={id}
              data-selected={value === id}
            >
              {recommendationId && (
                <span
                  className="publication-package-recommendation"
                  id={recommendationId}
                >
                  Recomandat
                </span>
              )}
              <label>
                <input
                  type="radio"
                  name="publication-package"
                  value={id}
                  checked={value === id}
                  aria-describedby={
                    recommendationId
                      ? `${recommendationId} ${priceId}`
                      : editorHeadingId
                        ? priceId
                        : undefined
                  }
                  disabled={locked && value !== id}
                  onChange={() => onChange(id)}
                />
                <span className="publication-package-content">
                  <span className="publication-package-name">{offer.name}</span>
                  {!editorHeadingId && <strong>{price}</strong>}
                  <span>{offer.description}</span>
                  {!editorHeadingId && <small>{terms}</small>}
                </span>
              </label>
              {editorHeadingId && (
                <div className="publication-package-footer">
                  <span className="publication-package-cost" id={priceId}>
                    <strong>{price}</strong>
                    <small>{terms}</small>
                  </span>
                  {offer.includesVideo && (
                    <button
                      type="button"
                      className="publication-example-button"
                      aria-haspopup="dialog"
                      onClick={() => setExampleOpen(true)}
                    >
                      Vezi exemplu
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {locked && (
        <p>
          Proprietatea are deja această variantă. Publicarea nu necesită o nouă
          plată.
        </p>
      )}
      {exampleOpen && (
        <PropertyEditorDialog
          labelledBy="publication-example-title"
          onClose={() => setExampleOpen(false)}
        >
          <div className="publish-dialog-heading">
            <h2 id="publication-example-title">Exemplu de videoclip</h2>
          </div>
          <video
            className="publication-example-video"
            src="/videos/publication-video-example.mp4"
            poster="/videos/publication-video-example-poster.webp"
            aria-label="Videoclip demonstrativ al unei proprietăți"
            controls
            playsInline
            preload="metadata"
          />
        </PropertyEditorDialog>
      )}
    </fieldset>
  );
}
