import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { StateBadge } from "./StatusBadge.jsx";

export default function DashboardCard({ icon: Icon, tone, title, text, to, note, unavailable, unavailableLabel, cta }) {
  return (
    <article className="dashboard-action">
      <span className={`dashboard-feature-icon tone-${tone}`}><Icon size={23} aria-hidden="true" /></span>
      <h3>{title}</h3>
      <p>{text}</p>
      {note && <div className="dashboard-action-note"><StateBadge>{note}</StateBadge></div>}
      <Link className={`btn ${unavailable ? "dashboard-action-neutral" : "btn-primary"}`} to={to}
        title={unavailable ? cta : undefined}
        aria-label={unavailable ? `${unavailableLabel} · ${unavailable} · ${cta}` : `${cta} · ${title}`}>
        {unavailable && <span className="dot" aria-hidden="true" />}
        {unavailable ? unavailableLabel : cta}
        {!unavailable && <ArrowRight size={17} className="flip-rtl" aria-hidden="true" />}
      </Link>
    </article>
  );
}
