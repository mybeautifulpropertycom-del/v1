export function InquiryEmailPreference({ disabled }: { disabled: boolean }) {
  return (
    <label className="inquiry-email-preference">
      <input name="property-followup" type="checkbox" disabled={disabled} />
      Vreau să primesc încă un email cu detaliile acestei proprietăți.
    </label>
  );
}
