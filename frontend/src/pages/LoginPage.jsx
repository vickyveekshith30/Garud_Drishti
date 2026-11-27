import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Anchor,
  ShieldCheck,
  Truck,
  Building2,
  PackageCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

const DEMO_ACCOUNTS = [
  {
    label: "Exporter",
    subtitle: "Mangalore Cashew & Spice",
    email: "exporter@garud.in",
    password: "Password@123",
    role: "EXPORTER_IMPORTER",
    icon: PackageCheck,
  },
  {
    label: "Importer",
    subtitle: "Mumbai Coastal Foods",
    email: "importer@garud.in",
    password: "Password@123",
    role: "EXPORTER_IMPORTER",
    icon: ShieldCheck,
  },
  {
    label: "Logistics",
    subtitle: "Konkan Express Cargo",
    email: "logistics@garud.in",
    password: "Password@123",
    role: "LOGISTICS",
    icon: Truck,
  },
  {
    label: "Port Authority",
    subtitle: "New Mangalore Port",
    email: "port@garud.in",
    password: "Password@123",
    role: "PORT_AUTHORITY",
    icon: Building2,
  },
];

export default function LoginPage() {
  const { login, register } = useAuth();
  const navigate = useNavigate();

  const [isRegister, setIsRegister] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("exporter@garud.in");
  const [password, setPassword] = useState("Password@123");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState("EXPORTER_IMPORTER");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleQuickFill = (acc) => {
    setIsRegister(false);
    setEmail(acc.email);
    setPassword(acc.password);
    setError("");
  };

  const handleModeSwitch = (registerMode) => {
    setIsRegister(registerMode);
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (isRegister) {
        await register(name, email, password, role);
      } else {
        await login(email, password);
      }
      navigate("/");
    } catch (err) {
      setError(err?.response?.data?.detail || "Authentication failed. Check credentials.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#111111] border border-neutral-800 rounded-2xl p-8 sm:p-10 flex flex-col justify-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#171717] border border-neutral-700 text-neutral-200 text-xs sm:text-sm font-semibold mb-5 w-fit">
            <Anchor className="w-4 h-4 text-[#ff3232]" />
            Garud Drishti &bull; Maritime &amp; Coastal Audit OS
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight leading-tight mb-4 text-white">
            Tamper-Evident Custody &amp; Deterministic Delay Attribution
          </h1>
          <p className="text-sm sm:text-base text-neutral-400 leading-relaxed max-w-2xl">
            Built for Indian MSME exporters, coastal carriers, and mid-size ports like New
            Mangalore Port. Uses two-party QR handovers, SHA-256 hash chains, offshore weather
            telemetry, and offline-first sync with zero extra hardware.
          </p>
        </div>

        <div className="lg:col-span-5 bg-white text-[#0a0a0a] rounded-2xl p-6 sm:p-8 shadow-2xl border border-neutral-800">
          <div className="flex gap-2 bg-neutral-100 p-1 rounded-xl mb-6 border border-[#e5e5e5]">
            <button
              type="button"
              onClick={() => handleModeSwitch(false)}
              className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${
                !isRegister
                  ? "bg-[#0a0a0a] text-white shadow-sm"
                  : "text-[#525252] hover:text-[#0a0a0a]"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch(true)}
              className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${
                isRegister
                  ? "bg-[#0a0a0a] text-white shadow-sm"
                  : "text-[#525252] hover:text-[#0a0a0a]"
              }`}
            >
              Register Account
            </button>
          </div>

          <div className="mb-5">
            <h2 className="font-serif text-2xl font-bold tracking-tight text-[#0a0a0a]">
              {isRegister ? "Create stakeholder account" : "Sign in to Garud Drishti"}
            </h2>
            <p className="text-xs text-[#525252] mt-1">
              {isRegister
                ? "Register your organization to verify custody handovers."
                : "Verify custody handovers, weather telemetry, and audit verdicts."}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && (
              <div>
                <label className="block text-xs font-semibold text-[#171717] mb-1.5">
                  Organization / Full Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Coastal Traders Pvt Ltd"
                  className="w-full rounded-xl border border-[#e5e5e5] bg-white px-3.5 py-2.5 text-sm text-[#0a0a0a] placeholder:text-neutral-400 focus:outline-none focus:border-[#0a0a0a] focus:ring-2 focus:ring-black/10"
                  required
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#171717] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  className="w-full rounded-xl border border-[#e5e5e5] bg-white pl-10 pr-3.5 py-2.5 text-sm text-[#0a0a0a] placeholder:text-neutral-400 focus:outline-none focus:border-[#0a0a0a] focus:ring-2 focus:ring-black/10"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#171717] mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-[#e5e5e5] bg-white pl-10 pr-10 py-2.5 text-sm text-[#0a0a0a] placeholder:text-neutral-400 focus:outline-none focus:border-[#0a0a0a] focus:ring-2 focus:ring-black/10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-[#0a0a0a] p-0.5"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {isRegister && (
              <div>
                <label className="block text-xs font-semibold text-[#171717] mb-1.5">
                  Stakeholder Role
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full rounded-xl border border-[#e5e5e5] bg-white px-3.5 py-2.5 text-sm text-[#0a0a0a] focus:outline-none focus:border-[#0a0a0a] focus:ring-2 focus:ring-black/10"
                >
                  <option value="EXPORTER_IMPORTER">EXPORTER_IMPORTER</option>
                  <option value="LOGISTICS">LOGISTICS</option>
                  <option value="PORT_AUTHORITY">PORT_AUTHORITY</option>
                </select>
              </div>
            )}

            {error && (
              <div className="text-xs font-medium text-[#0a0a0a] bg-[#fff5f5] border border-[#ff3232] rounded-xl p-3">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl text-sm font-bold bg-[#0a0a0a] hover:bg-[#171717] text-white transition disabled:opacity-50"
            >
              {loading
                ? "Processing..."
                : isRegister
                ? "Create Account"
                : "Sign In to Dashboard"}
            </button>
          </form>

          {!isRegister && (
            <>
              <div className="relative my-5">
                <div className="absolute inset-0 flex items-center" aria-hidden="true">
                  <div className="w-full border-t border-[#e5e5e5]" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-[#525252] font-medium">
                    Or quick-fill a demo role
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {DEMO_ACCOUNTS.map((acc) => {
                  const Icon = acc.icon;
                  const isSelected = email === acc.email;
                  return (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => handleQuickFill(acc)}
                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition ${
                        isSelected
                          ? "border-[#ff3232] bg-[#fafafa] shadow-sm"
                          : "border-[#e5e5e5] bg-white hover:border-[#111111]"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? "text-[#ff3232]" : "text-[#0a0a0a]"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0a0a0a]">
                            {acc.label}
                          </div>
                          <div className="text-[11px] text-[#525252] truncate">
                            {acc.subtitle}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-[#525252] shrink-0">
                        {acc.email}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="mt-5 text-center text-xs text-[#525252]">
            {isRegister ? (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => handleModeSwitch(false)}
                  className="font-semibold text-[#0a0a0a] hover:text-[#ff3232] hover:underline"
                >
                  Sign in here
                </button>
              </>
            ) : (
              <>
                Need an account?{" "}
                <button
                  type="button"
                  onClick={() => handleModeSwitch(true)}
                  className="font-semibold text-[#0a0a0a] hover:text-[#ff3232] hover:underline"
                >
                  Register here
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
