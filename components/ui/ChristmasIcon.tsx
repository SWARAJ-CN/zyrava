type Motif = "santa" | "tree" | "mic" | "star" | "radio" | "mitten" | "stocking" | "cabin" | "gift" | "wreath" | "globe";

export function ChristmasIcon({ motif, className }: { motif: Motif; className: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 32 32" className={className}>
      <use href={`/christmas/buttons.svg#${motif}`} />
    </svg>
  );
}
