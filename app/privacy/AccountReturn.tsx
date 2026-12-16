"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import styles from "./Privacy.module.css";

export function AccountReturn({ from }: { from: "login" | "register" }) {
  const { status } = useAuth();
  if (status !== "anonymous") return null;

  return (
    <Link href={from === "register" ? "/register" : "/login"} replace className={styles.back + " mt-2"}>
      <ArrowLeft size={17} aria-hidden /> {from === "register" ? "Back to register" : "Back to login"}
    </Link>
  );
}
