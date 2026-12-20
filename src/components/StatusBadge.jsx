export function StateBadge({ tone = "gray", children }) {
  return <span className={`badge badge-${tone}`}><span className="dot" aria-hidden="true" />{children}</span>;
}
