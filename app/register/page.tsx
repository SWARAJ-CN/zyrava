import type { Metadata } from "next";
import { AuthScreen } from "@/components/auth/AuthScreen";

export const metadata: Metadata = {
  title: "Create account · ZYRAVA",
  description: "Create a ZYRAVA account with your email address or phone number.",
};

export default function RegisterPage() {
  return <AuthScreen mode="register" />;
}
