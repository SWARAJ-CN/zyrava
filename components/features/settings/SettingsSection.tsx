import type { ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import styles from "./Settings.module.css";

export function SettingsSection({ title, icon: Icon, children, onToggle }: {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
  onToggle?: (open: boolean) => void;
}) {
  return (
    <details name="settings-sections" className={styles.section} onToggle={onToggle ? e => onToggle(e.currentTarget.open) : undefined}>
      <summary className={styles.heading}>
        <Icon aria-hidden />
        {title}
        <ChevronDown className={styles.chevron} aria-hidden />
      </summary>
      <div className={styles.reveal}>
        <div className={styles.body}>{children}</div>
      </div>
    </details>
  );
}
