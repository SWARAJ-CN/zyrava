"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { MessageSquare, Star } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { InstallModal } from "./InstallModal";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";

type Ad = { id: string; message: string; impression: string };
type HomeOptions = { ad: Ad | null; round: string | null };

function InitialAd({ ad, onEnd }: { ad: Ad; onEnd: () => void }) {
  const card = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!ready || !card.current) return;
    let visible = false;
    let counted = false;
    let remaining = 5000;
    let started = 0;
    let timer: number | undefined;
    const element = card.current;
    const record = () => {
      if (counted || !visible || document.hidden) return;
      const bounds = element.getBoundingClientRect();
      const x = (Math.max(0, bounds.left) + Math.min(innerWidth, bounds.right)) / 2;
      const y = (Math.max(0, bounds.top) + Math.min(innerHeight, bounds.bottom)) / 2;
      if (!element.contains(document.elementFromPoint(x, y))) return;
      counted = true;
      void apiFetch("/api/home-feed/view", {
        method: "POST", auth: false, body: { ad: ad.id, impression: ad.impression },
      }).catch(() => { counted = false; });
    };
    function update() {
      if (started) remaining -= performance.now() - started;
      window.clearTimeout(timer);
      started = 0;
      if (!document.hidden) {
        record();
        started = performance.now();
        timer = window.setTimeout(onEnd, Math.max(0, remaining));
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      record();
    }, { threshold: 0.5 });
    observer.observe(element);
    const visibilityCheck = window.setInterval(record, 1000);
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", record);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(visibilityCheck);
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", record);
    };
  }, [ad.id, ad.impression, onEnd, ready]);

  return <aside ref={card} aria-label="Advertisement" className="mt-4 flex items-center gap-4 overflow-hidden rounded-2xl border border-separator bg-surface p-3 sm:gap-5">
    <Image src={'/api/home-feed/thumbnail/' + ad.id} alt="" width={112} height={80} loading="eager"
      className="h-20 w-24 shrink-0 rounded-xl object-cover sm:w-28" onLoad={() => setReady(true)} onError={onEnd} />
    <div className="min-w-0"><span className="text-xs font-semibold text-muted">Advertisement</span>
      <p className="mt-1 whitespace-pre-line break-words text-sm font-medium sm:text-base">{ad.message}</p>
    </div>
  </aside>;
}

function FeedbackCard({ round, userId }: { round: string; userId: string }) {
  const dismissKey = 'zyrava:feedback:' + userId + ':' + round;
  const [open, setOpen] = useState(() => {
    try { return !sessionStorage.getItem(dismissKey); } catch { return true; }
  });
  const [rating, setRating] = useState(0);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  function close() {
    setOpen(false);
    try { sessionStorage.setItem(dismissKey, "1"); } catch { /* Storage can be unavailable. */ }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!rating || busy) return;
    setBusy(true);
    setError("");
    try {
      await apiFetch("/api/home-feed/feedback", { method: "POST", body: { round, rating, message } });
      setOpen(false);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) { setOpen(false); setDone(true); }
      setError(err instanceof Error ? err.message : "Could not send feedback. Try again.");
    } finally { setBusy(false); }
  }
  if (done) return <p role="status" className="mt-3 text-sm text-muted">{error || "Thanks for sharing your feedback."}</p>;
  return <>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-separator bg-surface p-4">
      <span className="flex items-center gap-2 font-medium"><MessageSquare className="size-4 text-brand" />How is Zyrava?</span>
      <Button variant="secondary" onClick={() => setOpen(true)}>Give feedback</Button>
    </div>
    <Modal open={open} onClose={close} title="How is your listening experience?" size="sm">
      <form className="grid gap-5" onSubmit={submit}>
        <fieldset><legend className="text-sm font-medium">Your rating</legend>
          <div className="mt-2 flex gap-1">{[1, 2, 3, 4, 5].map(value => <label key={value} className="cursor-pointer">
            <input type="radio" className="peer sr-only" name="feedback-rating" aria-label={value + (value === 1 ? " star" : " stars")}
              value={value} checked={rating === value} onChange={() => setRating(value)} required />
            <span className="grid size-10 place-items-center rounded-lg peer-focus-visible:outline-2 peer-focus-visible:outline-brand">
              <Star aria-hidden className={cn("size-7 text-muted", value <= rating && "fill-brand text-brand")} />
            </span>
          </label>)}</div>
        </fieldset>
        <label className="grid gap-2 text-sm font-medium">Message (optional)
          <textarea rows={3} maxLength={1500} value={message} onChange={e => setMessage(e.target.value)}
            className="w-full resize-y rounded-xl border border-separator bg-surface-secondary p-3 text-base" />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={!rating || busy} loading={busy}>Submit feedback</Button>
      </form>
    </Modal>
  </>;
}

function FeedContent({ userId }: { userId?: string }) {
  const [options, setOptions] = useState<HomeOptions | null>(null);
  const [adEnded, setAdEnded] = useState(false);
  const endAd = useCallback(() => setAdEnded(true), []);
  useEffect(() => {
    let current = true;
    let pending = false;
    async function refresh() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const result = await apiFetch<HomeOptions>("/api/home-feed", { auth: !!userId });
        // Returning to the tab refreshes feedback eligibility. Ads only play on arrival.
        if (current) setOptions(previous => previous ? { ...previous, round: result.round } : result);
      } catch {
        if (current) setOptions(previous => previous ?? { ad: null, round: null });
      } finally { pending = false; }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [userId]);
  if (!options) return null;
  if (options.ad && !adEnded) return <InitialAd ad={options.ad} onEnd={endAd} />;
  return options.round && userId ? <FeedbackCard key={options.round} round={options.round} userId={userId} /> : <InstallModal />;
}

export function HomeFeedOptions() {
  const { user, status } = useAuth();
  return status === "loading" ? null : <FeedContent key={user?.id ?? "guest"} userId={user?.id} />;
}
