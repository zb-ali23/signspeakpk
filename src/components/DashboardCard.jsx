import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { AvailabilityBadge } from "./StatusBadge.jsx";

export default function DashboardCard({ icon: Icon, title, text, to, availability, cta }) {
  return (
    <div className="card feature-card">
      <div className="row-between">
        <span className="feature-icon"><Icon size={22} aria-hidden="true" /></span>
        {availability && <AvailabilityBadge kind={availability} />}
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
      {to && <Link className="btn btn-secondary btn-sm" to={to} style={{ alignSelf: "flex-start" }}>{cta || "Open"} <ArrowRight size={16} className="flip-rtl" /></Link>}
    </div>
  );
}
