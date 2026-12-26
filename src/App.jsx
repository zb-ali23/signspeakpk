import { lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import AppLayout from "./layouts/AppLayout.jsx";
import AuthLayout from "./layouts/AuthLayout.jsx";
import { ProtectedRoute, AdminRoute, GuestRoute } from "./routes/ProtectedRoute.jsx";
import Landing from "./pages/Landing.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import VerifyEmail from "./pages/VerifyEmail.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import { NotFound, Unauthorized } from "./pages/ErrorPages.jsx";

// Heavier pages load on demand to keep the first load light.
const Recognition = lazy(() => import("./pages/Recognition.jsx"));
const TextToSign = lazy(() => import("./pages/TextToSign.jsx"));
const VoiceToSign = lazy(() => import("./pages/VoiceToSign.jsx"));
const VideoCall = lazy(() => import("./pages/VideoCall.jsx"));
const History = lazy(() => import("./pages/History.jsx"));
const Vocabulary = lazy(() => import("./pages/Vocabulary.jsx"));
const Feedback = lazy(() => import("./pages/Feedback.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));
const Settings = lazy(() => import("./pages/Settings.jsx"));
const Onboarding = lazy(() => import("./pages/Onboarding.jsx"));
const TwoFactor = lazy(() => import("./pages/TwoFactor.jsx"));
const ChangePassword = lazy(() => import("./pages/ChangePassword.jsx"));
const Accounts = lazy(() => import("./pages/admin/Accounts.jsx"));
const M6Review = import.meta.env.DEV ? lazy(() => import("./pages/M6Review.jsx")) : null;

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route element={<GuestRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
        </Route>
      </Route>
      <Route element={<AuthLayout />}>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/app/onboarding" element={<Onboarding />} />
          <Route path="/app/mfa" element={<TwoFactor />} />
        </Route>
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="recognition" element={<Recognition />} />
          <Route path="text-to-sign" element={<TextToSign />} />
          {M6Review && <Route path="m6-review" element={<M6Review />} />}
          <Route path="voice-to-sign" element={<VoiceToSign />} />
          <Route path="video-call" element={<VideoCall />} />
          <Route path="history" element={<History />} />
          <Route path="vocabulary" element={<Vocabulary />} />
          <Route path="feedback" element={<Feedback />} />
          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<Settings />} />
          <Route path="change-password" element={<ChangePassword />} />
          <Route element={<AdminRoute />}>
            <Route path="admin/accounts" element={<Accounts />} />
          </Route>
          <Route path="*" element={<NotFound inApp />} />
        </Route>
      </Route>
      <Route path="/unauthorized" element={<Unauthorized />} />
      <Route path="/dashboard" element={<Navigate to="/app" replace />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
