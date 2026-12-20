import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { StateBadge } from "./StatusBadge.jsx";

export default function DashboardCard({ icon: Icon, title, text, to, note, cta }) {
  return (
    <div className="card feature-card">
      <div className="row-between">
        <span className="feature-icon"><Icon size={22} aria-hidden="true" /></span>
        {note && <StateBadge tone="gray">{note}</StateBadge>}
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
      {to && <Link className="btn btn-secondary btn-sm" to={to} aria-label={`${cta || "Open"} · ${title}`} style={{ alignSelf: "flex-start" }}>{cta || "Open"} <ArrowRight size={16} className="flip-rtl" aria-hidden="true" /></Link>}
    </div>
  );
}
