"use client";

import { Check } from "lucide-react";
import { templates, type TemplateId } from "@/lib/model";
import { TemplateMiniature } from "./template-miniature";

export function PropertyTemplateChoices({
  value,
  coverImage,
  onChange,
  guide = false,
}: {
  value: TemplateId;
  coverImage?: string;
  onChange: (template: TemplateId) => void;
  guide?: boolean;
}) {
  return (
    <div
      className="template-choices"
      data-guide-design-input={guide || undefined}
    >
      {templates.map((template) => {
        const selected = template.id === value;
        return (
          <button
            type="button"
            key={template.id}
            className={`template-choice${selected ? " selected" : ""}`}
            data-guide-template-choice={guide || undefined}
            aria-pressed={selected}
            onClick={() => onChange(template.id)}
          >
            <TemplateMiniature template={template.id} coverImage={coverImage} />
            <div>
              <span>
                <strong>{template.name}</strong>
                <small>{template.tag}</small>
              </span>
              <span className="radio-circle" aria-hidden="true">
                {selected && <Check size={14} />}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
