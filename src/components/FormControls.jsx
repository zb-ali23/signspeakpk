import { useId, useLayoutEffect, useRef, useState } from "react";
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
  const group = useRef(null);
  const previous = useRef(null);
  useLayoutEffect(() => {
    const selected = group.current.querySelector('[aria-pressed="true"]');
    const from = previous.current;
    previous.current = selected;
    if (!from?.isConnected || !selected || from === selected || group.current.closest(".landing-page")) return;
    // Actual button positions also cover unequal labels, wrapped rows and RTL.
    selected.style.setProperty("--segment-x", `${from.offsetLeft - selected.offsetLeft}px`);
    selected.style.setProperty("--segment-y", `${from.offsetTop - selected.offsetTop}px`);
    selected.style.setProperty("--segment-scale", String(from.offsetWidth / (selected.offsetWidth || 1)));
    selected.setAttribute("data-slide", "");
    return () => selected.removeAttribute("data-slide");
  }, [value]);

  return (
    <div className="segmented" ref={group} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
