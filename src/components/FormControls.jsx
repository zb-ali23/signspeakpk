import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

export function FormField({ label, error, hint, children, id, labelAction }) {
  return (
    <div className="field">
      {labelAction ? (
        <div className="field-heading">
          <label htmlFor={id}>{label}</label>
          {labelAction}
        </div>
      ) : label && <label htmlFor={id}>{label}</label>}
      {children}
      {hint && !error && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
      {error && <span className="field-error" id={`${id}-error`} role="alert">{error}</span>}
    </div>
  );
}

export function TextInput({ label, error, hint, id: givenId, leadingIcon: Icon, ...props }) {
  const auto = useId();
  const id = givenId || auto;
  const input = <input id={id} className="input" aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined} {...props} />;
  return (
    <FormField label={label} error={error} hint={hint} id={id}>
      {Icon ? <div className="input-with-leading-icon"><Icon className="input-leading-icon" size={18} aria-hidden="true" />{input}</div> : input}
    </FormField>
  );
}

export function PasswordInput({ label, error, hint, hintId, id: givenId, labelAction, leadingIcon: Icon, ...props }) {
  const auto = useId();
  const id = givenId || auto;
  const [show, setShow] = useState(false);
  const { t } = useSettings();
  return (
    <FormField label={label} error={error} hint={hint} id={id} labelAction={labelAction}>
      <div className={Icon ? "input-group input-with-leading-icon" : "input-group"} dir="ltr">
        {Icon && <Icon className="input-leading-icon" size={18} aria-hidden="true" />}
        <input id={id} type={show ? "text" : "password"} className="input ltr" aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : hintId} {...props} />
        <button type="button" className="icon-btn" onClick={() => setShow((s) => !s)} aria-label={t("showPassword")} aria-pressed={show} disabled={props.disabled}>
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </FormField>
  );
}

export function Switch({ checked, onChange, label, id: givenId, disabled }) {
  const auto = useId();
  const id = givenId || auto;
  return (
    <label className="switch" htmlFor={id}>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} aria-label={label} />
      <span />
    </label>
  );
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
