"use client";

import { Earth, LocateFixed, MapPin, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";

interface MixLocationModalProps {
  open: boolean;
  locating: boolean;
  onLocate: () => void;
  onWorldwide: () => void;
}

function SoundWave() {
  return (
    <span className="flex items-center gap-1">
      {[6, 12, 20, 10, 26, 40, 20, 32, 14].map((height, index) => (
        <span key={index} className="w-1 rounded-full bg-current" style={{ height, opacity: (index + 2) / 11 }} />
      ))}
    </span>
  );
}

export function MixLocationModal({ open, locating, onLocate, onWorldwide }: MixLocationModalProps) {
  return (
    <Modal open={open} onClose={onWorldwide} title="Choose your mix" size="sm">
      <div className="grid gap-5 pb-1">
        <div className="text-center">
          <div aria-hidden className="mb-4 flex items-center justify-center gap-4 text-brand">
            <SoundWave />
            <span className="grid size-14 place-items-center rounded-full bg-accent-soft">
              <MapPin className="size-7" />
            </span>
            <span className="-scale-x-100"><SoundWave /></span>
          </div>
          <h3 className="text-balance text-xl font-bold tracking-tight text-foreground">What’s popular near you?</h3>
          <p className="mt-2 text-pretty text-sm leading-relaxed text-muted">
            Zyrava uses your location to find trending songs and new releases in your region.
          </p>
        </div>
        <p className="flex items-start gap-2 rounded-xl bg-surface-secondary p-3 text-xs leading-relaxed">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
          Your exact location stays on this device. Zyrava only receives country and state codes for your mix.
        </p>
        <div className="grid gap-2">
          <Button type="button" className="min-h-11 w-full" loading={locating} onClick={onLocate}>
            {!locating && <LocateFixed aria-hidden className="size-4" />}
            {locating ? "Finding your region…" : "Use my location"}
          </Button>
          <Button type="button" variant="outline" className="min-h-11 w-full" onClick={onWorldwide}>
            <Earth aria-hidden className="size-4" />Worldwide mix
          </Button>
        </div>
      </div>
    </Modal>
  );
}
