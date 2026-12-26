import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { PageLoader } from "../components/Feedback.jsx";
import { safeReturnPath } from "../utils/navigation.js";

// Hides pages from signed out users. Real protection is enforced by the server on every request (SRS FR 03).
export function ProtectedRoute() {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (user.mfaRequired) return loc.pathname === "/app/mfa" ? <Outlet /> : <Navigate to="/app/mfa" replace />;
  if (!user.profile && loc.pathname !== "/app/onboarding") return <Navigate to="/app/onboarding" replace />;
  if (user.mustChangePassword && loc.pathname !== "/app/change-password") return <Navigate to="/app/change-password" replace />;
  return <Outlet />;
}

export function AdminRoute() {
  const { user } = useAuth();
  if (user?.role !== "admin") return <Navigate to="/unauthorized" replace />;
  return <Outlet />;
}

export function GuestRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (user) return <Navigate to={safeReturnPath(location.state?.from)} replace />;
  return <Outlet />;
}
