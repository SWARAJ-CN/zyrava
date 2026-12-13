"use client";

import { userMessage } from "@/lib/user-error";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, MessageSquare, Share2, Star } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useGuestLock } from "@/components/providers/GuestLockProvider";
import { ShareAppModal } from "./ShareAppModal";
import { InstallModal } from "./InstallModal";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { apiFetch, ApiError } from "@/lib/api";
import { cn } from "@/lib/cn";

type Ad = { id: string; message: string; impression: string; button?: { label: string; url: string } | null };
type HomeOptions = { ad: Ad | null; round: string | null; share: { round: string; artworkVersion: string | null } | null };

function InitialAd({ ad, onEnd }: { ad: Ad; onEnd: () => void }) {
  const card = useRef<HTMLDivElement>(null);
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

  return <Modal open onClose={onEnd} title="Advertisement" size="sm">
    <div className="overflow-hidden rounded-2xl border border-separator bg-surface">
      <div ref={card} className="bg-surface-secondary">
        <Image src={'/api/home-feed/thumbnail/' + ad.id} alt="" width={720} height={480} loading="eager"
          className="block h-[clamp(8rem,34dvh,18rem)] w-full object-contain" onLoad={() => setReady(true)} onError={onEnd} />
      </div>
      <div className="grid gap-3 p-4">
        <p className="whitespace-pre-line break-words text-base font-medium leading-snug">{ad.message}</p>
        {ad.button?.label && /^https?:\/\//i.test(ad.button.url) && <a href={ad.button.url} target="_blank" rel="noopener noreferrer"
          className={cn(buttonClasses("primary"), "h-auto min-h-11 w-full justify-between gap-3 whitespace-normal py-2.5 text-start")}>
          <span className="min-w-0 [overflow-wrap:anywhere]">{ad.button.label}</span><ArrowUpRight aria-hidden className="size-4 shrink-0" />
        </a>}
      </div>
    </div>
  </Modal>;
}

function FeedbackCard({ round, userId, suspended }: { round: string; userId: string; suspended: boolean }) {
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
      setError(userMessage(err, "Could not send feedback. Try again."));
    } finally { setBusy(false); }
  }
  if (done) return <p role="status" className="mt-3 text-sm text-muted">{error || "Thanks for sharing your feedback."}</p>;
  return <>
    <div className="snow-card mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-separator bg-surface p-4">
      <span className="flex items-center gap-2 font-medium"><MessageSquare className="size-4 text-brand" />How is Zyrava?</span>
      <Button variant="secondary" onClick={() => setOpen(true)}>Give feedback</Button>
    </div>
    <Modal open={open && !suspended} onClose={close} title="How is your listening experience?" size="sm">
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

function HomePrompts({ options, userId }: { options: HomeOptions; userId?: string }) {
  const share = options.share;
  const dismissKey = share && "zyrava:share:" + (userId ?? "guest") + ":" + share.round;
  const [shareOpen, setShareOpen] = useState(() => {
    if (!dismissKey) return false;
    try { return !sessionStorage.getItem(dismissKey); } catch { return true; }
  });
  function closeShare() {
    setShareOpen(false);
    if (dismissKey) {
      try { sessionStorage.setItem(dismissKey, "1"); } catch { /* Keep dismissal in memory. */ }
    }
  }
  return <>
    {share && <div className="mt-4">
      <Button variant="secondary" onClick={() => setShareOpen(true)}><Share2 aria-hidden className="size-4" />Share with your friends</Button>
      {shareOpen && <ShareAppModal key={share.artworkVersion} artworkVersion={share.artworkVersion} onClose={closeShare} />}
    </div>}
    {options.round && userId
      ? <FeedbackCard key={options.round} round={options.round} userId={userId} suspended={shareOpen} />
      : !shareOpen && <InstallModal />}
  </>;
}

function FeedContent({ userId }: { userId?: string }) {
  const { loginOpen } = useGuestLock();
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
        if (current) setOptions(previous => previous ? { ...result, ad: previous.ad } : result);
      } catch {
        if (current) setOptions(previous => previous ?? { ad: null, round: null, share: null });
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
  if (!options || (!userId && loginOpen)) return null;
  if (options.ad && !adEnded) return <InitialAd ad={options.ad} onEnd={endAd} />;
  return <HomePrompts key={options.share?.round ?? "no-share"} options={options} userId={userId} />;
}

export function HomeFeedOptions() {
  const { user, status } = useAuth();
  return status === "loading" ? null : <FeedContent key={user?.id ?? "guest"} userId={user?.id} />;
}
