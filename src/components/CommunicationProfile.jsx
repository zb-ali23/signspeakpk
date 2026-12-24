import { useId } from "react";
import { Info } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function CommunicationProfile({ value, onChange, error, hiddenLegend = false, compact = false }) {
  const { t } = useSettings();
  const id = useId();
  const options = [
    { value: "deaf", title: compact ? "Deaf or hard of hearing" : "profileDeaf", hint: compact ? "Captions and signing avatar during calls." : "profileDeafHint" },
    { value: "hearing", title: "profileHearing", hint: compact ? "Captions only during calls." : "profileHearingHint" },
  ];

  return (
    <fieldset className="profile-choices" aria-describedby={error ? id + "-error " + id : id}>
      <legend className={hiddenLegend ? "sr-only" : "label"}>{t("communicationProfile")}</legend>
      <div className="choice-grid">
        {options.map((option) => (
          <label className={value === option.value ? "choice selected" : "choice"} key={option.value}>
            <input type="radio" name="profile" value={option.value} checked={value === option.value} required
              aria-invalid={Boolean(error)} onChange={() => onChange(option.value)} />
            <span><strong>{t(option.title)}</strong><small>{t(option.hint)}</small></span>
          </label>
        ))}
      </div>
      {error && <p id={id + "-error"} className="field-error" role="alert">{t(error)}</p>}
      <small id={id} className={compact ? "muted profile-note" : "muted"}>
        {compact && <Info size={15} aria-hidden="true" />}
        {t(compact ? "This preference changes the layout only. Permissions stay the same." : "profileNote")}
      </small>
    </fieldset>
  );
}
