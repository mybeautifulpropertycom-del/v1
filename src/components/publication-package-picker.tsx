"use client";
import { useState } from "react";
import { Images, Play, Video } from "lucide-react";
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
          const Icon = offer.includesVideo ? Video : Images;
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
              <label>
                <input
                  type="radio"
                  name="publication-package"
                  value={id}
                  checked={value === id}
                  disabled={locked && value !== id}
                  onChange={() => onChange(id)}
                />
                <span className="publication-package-content">
                  <span className="publication-package-name">
                    {editorHeadingId && (
                      <span className="publication-package-icon">
                        <Icon size={17} aria-hidden="true" />
                      </span>
                    )}
                    {offer.name}
                  </span>
                  <strong>
                    {administrator || offer.price === 0 ? (
                      "Gratuit"
                    ) : (
                      <>
                        {offer.price} <small>RON</small>
                      </>
                    )}
                  </strong>
                  <span>{offer.description}</span>
                  {!editorHeadingId && <small>{terms}</small>}
                </span>
              </label>
              {editorHeadingId && (
                <div className="publication-package-footer">
                  <small>{terms}</small>
                  {offer.includesVideo && (
                    <button
                      type="button"
                      className="publication-example-button"
                      aria-haspopup="dialog"
                      onClick={() => setExampleOpen(true)}
                    >
                      <Play size={14} aria-hidden="true" />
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
            src="/videos/template-property-tour.mp4"
            poster="/videos/template-property-tour-poster.webp"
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
