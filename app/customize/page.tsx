"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, Menu, SlidersHorizontal } from "lucide-react";
import styles from "@/components/features/customization/CustomizeConsole.module.css";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMusicPlayer } from "@/components/providers/MusicPlayerProvider";
import { cn } from "@/lib/cn";

const CustomizeConsole = dynamic(
  () =>
    import("@/components/features/customization/CustomizeConsole").then(
      (module) => module.CustomizeConsole,
    ),
  {
    loading: () => (
      <p className="p-8 text-muted" role="status">
        Opening Customize…
      </p>
    ),
  },
);

export default function CustomizePage() {
  const { personalExperience } = useAuth();
  const { sidebarWide, setMobileNavOpen, current } = useMusicPlayer();
  const router = useRouter();
  useEffect(() => {
    if (personalExperience) router.replace("/");
  }, [personalExperience, router]);
  if (personalExperience) return null;
  return (
    <main
      data-playing={current ? "true" : undefined}
      className={cn(
        "customize-page dock-offset",
        !sidebarWide && "dock-offset--rail",
      )}
    >
      <header className={styles.header}>
        <span aria-hidden className={styles.mark}><SlidersHorizontal size={22} /></span>
        <h1 id="customize-title">Customize</h1>
        <Link href="/" className={styles.back} aria-label="Back to music">
          <ArrowLeft size={16} aria-hidden /><span>Back to music</span>
        </Link>
        <button type="button" className={styles.menu} onClick={() => setMobileNavOpen(true)} aria-label="Open navigation">
          <Menu size={20} aria-hidden />
        </button>
      </header>
      <CustomizeConsole />
    </main>
  );
}
