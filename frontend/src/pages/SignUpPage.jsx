import { useState } from "react";
import { useAuthStore } from "../store/useAuthStore";
import { FaRegEye, FaRegEyeSlash } from "react-icons/fa";
import { MdAlternateEmail, MdLockOutline } from "react-icons/md";
import { AiOutlineUser } from "react-icons/ai";
import { BiLoaderAlt } from "react-icons/bi";
import { HiMiniChatBubbleLeft } from "react-icons/hi2";
import { Link } from "react-router-dom";
import AuthImagePattern from "../components/AuthImagePattern";
import toast from "react-hot-toast";
import { Check, X } from "lucide-react";
import {
  EMAIL_REGEX,
  FULL_NAME_MIN_LENGTH,
  PASSWORD_RULES,
} from "../constants";

const SignUpPage = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    password: "",
  });

  const { signup, isSigningUp } = useAuthStore();

  // Signup rules: check the same rules as the server before submitting, so the user
  // learns what's wrong right away instead of after a round trip
  const validateForm = () => {
    if (!formData.fullName.trim()) return toast.error("Full name is required");
    if (formData.fullName.trim().length < FULL_NAME_MIN_LENGTH)
      return toast.error(`Full name must be at least ${FULL_NAME_MIN_LENGTH} letters`);
    if (!formData.email.trim()) return toast.error("Email is required");
    if (!EMAIL_REGEX.test(formData.email.trim()))
      return toast.error("Invalid email format");
    if (!formData.password) return toast.error("Password is required");
    const failed = PASSWORD_RULES.filter((rule) => !rule.test(formData.password));
    if (failed.length)
      return toast.error(
        `Password needs: ${failed.map((r) => r.label.toLowerCase()).join(", ")}`
      );

    return true;
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    const success = validateForm();

    if (success === true) signup(formData);
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      {/* left side */}
      <div className="flex flex-col justify-center items-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-8">
          {/* LOGO */}
          <div className="text-center mb-8">
            <div className="flex flex-col items-center gap-2 group">
              <div
                className="size-12 rounded-xl bg-primary/10 flex items-center justify-center 
              group-hover:bg-primary/20 transition-colors">
                <HiMiniChatBubbleLeft className="size-6 text-primary" />
              </div>
              <h1 className="text-2xl font-bold mt-2">Create Account</h1>
              <p className="text-base-content/60">
                Get started with your free account
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="form-control">
              <label className="label">
                <span className="label-text font-medium">Full Name</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <AiOutlineUser className="size-5 text-base-content/40 z-10" />
                </div>
                <input
                  type="text"
                  className={`input input-bordered w-full pl-10`}
                  placeholder="John Doe"
                  value={formData.fullName}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      fullName: e.target.value.toLowerCase(),
                    })
                  }
                />
              </div>
            </div>

            <div className="form-control">
              <label className="label">
                <span className="label-text font-medium">Email</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <MdAlternateEmail className="size-5 text-base-content/40 z-10" />
                </div>
                <input
                  type="email"
                  className={`input input-bordered w-full pl-10`}
                  placeholder="you@example.com"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="form-control">
              <label className="label">
                <span className="label-text font-medium">Password</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <MdLockOutline className="size-5 text-base-content/40 z-10" />
                </div>
                <input
                  type={showPassword ? "text" : "password"}
                  className={`input input-bordered w-full pl-10`}
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 pr-3 flex items-center"
                  onClick={() => setShowPassword(!showPassword)}>
                  {showPassword ? (
                    <FaRegEyeSlash className="size-5 text-base-content/40" />
                  ) : (
                    <FaRegEye className="size-5 text-base-content/40" />
                  )}
                </button>
              </div>

              {/* Signup rules: live checklist, ticked off as the password is typed */}
              <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs" aria-live="polite">
                {PASSWORD_RULES.map((rule) => {
                  const met = rule.test(formData.password);
                  return (
                    <li
                      key={rule.label}
                      className={`flex items-center gap-1.5 ${
                        met ? "text-success" : "text-base-content/60"
                      }`}>
                      {met ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                      {rule.label}
                    </li>
                  );
                })}
              </ul>
            </div>

            <button
              type="submit"
              className="btn btn-primary w-full"
              disabled={isSigningUp}>
              {isSigningUp ? (
                <>
                  <BiLoaderAlt className="size-5 animate-spin" />
                  Loading...
                </>
              ) : (
                "Create Account"
              )}
            </button>
          </form>

          <div className="text-center">
            <p className="text-base-content/60">
              Already have an account?{" "}
              <Link to="/login" className="link link-primary">
                Sign in
              </Link>
            </p>
          </div>
        </div>
      </div>

      {/* right side */}

      <AuthImagePattern
        title="Join our community"
        subtitle="Connect with friends, share moments, and stay in touch with your loved ones."
      />
    </div>
  );
};
export default SignUpPage;
