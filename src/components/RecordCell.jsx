export default function RecordCell({ label, children, ...props }) {
  return (
    <td role="cell" {...props}>
      <span className="record-label" aria-hidden="true">{label}</span>
      <div className="record-value">{children}</div>
    </td>
  );
}
