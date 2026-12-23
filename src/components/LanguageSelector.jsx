import { Languages } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { Segmented } from "./FormControls.jsx";

// value/onChange: "en" | "ur". Used for interface language and for input or output language.
export default function LanguageSelector({ value, onChange, label, compact = false, shortEnglish = false }) {
  const { t } = useSettings();
  return (
    <div className="row" style={{ gap: 8 }}>
      {!compact && <Languages size={18} aria-hidden="true" className="muted" />}
      {label && !compact && <span className="label">{label}</span>}
      <Segmented value={value} onChange={onChange} label={label || t("language")} options={[{ value: "en", label: <span lang="en" aria-label="English">{shortEnglish ? "EN" : "English"}</span> }, { value: "ur", label: <span lang="ur" dir="rtl">اردو</span> }]} />
    </div>
  );
}
