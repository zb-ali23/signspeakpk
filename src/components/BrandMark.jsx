import { Hand } from "lucide-react";

export default function BrandMark({ size = 22, light = false }) {
  return (
    <span className="brand-mark" style={light ? undefined : { background: "var(--navy)", color: "#fff" }} aria-hidden="true">
      <Hand size={size} />
    </span>
  );
}
