import { useId } from "react";
import { Upload } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function LocalFilePicker({ label, hint, accept, onPick, count, id: providedId }) {
  const automaticId = useId();
  const id = providedId || automaticId;
  const { settings, t } = useSettings();

  return (
    <div className="file-picker stack">
      <span className="label" id={id + "-label"}>{label}</span>
      <label className="btn btn-secondary file-picker-button" htmlFor={id}>
        <Upload size={16} aria-hidden="true" />{t("Choose local files")}
        <input id={id} className="sr-only" type="file" multiple accept={accept}
          aria-labelledby={id + "-label"} aria-describedby={id + "-hint " + id + "-count"}
          onChange={event => { onPick(Array.from(event.target.files)); event.target.value = ""; }} />
      </label>
      <small id={id + "-hint"}>{hint}</small>
      <small id={id + "-count"} role="status">
        {count ? <><bdi>{new Intl.NumberFormat(settings.uiLanguage).format(count)}</bdi> {t("files selected")}</> : t("No files selected")}
      </small>
    </div>
  );
}
