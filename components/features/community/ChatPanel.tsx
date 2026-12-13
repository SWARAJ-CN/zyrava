"use client";

import { updateDraft, type ChatDrafts } from "@/lib/chat-drafts";
import { chatPreviewText } from "@/lib/chat-stickers";
import { userMessage } from "@/lib/user-error";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { AnimatePresence } from "framer-motion";
import { Tabs } from "@heroui/react";
import { MessageBubble } from "./MessageBubble";
import { MessageActions, ConversationActions } from "./ChatActions";
import { MessageComposer } from "./MessageComposer";
import { Headphones, Loader2, MailOpen, MessagesSquare, MoreVertical, Music2, Music4, Send, UserPlus, Users, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Feedback";
import { ImagePreview } from "@/components/ui/ImagePreview";
import { useAuth } from "@/components/providers/AuthProvider";
import { useCommunity } from "@/components/providers/CommunityProvider";
import { useDeferAppUpdate } from "@/components/providers/PwaProvider";
import { type ChatPerson, type MessageItem, type RequestItem } from "@/lib/community";

const COMMUNITY_TABS = [
  { id: "threads", label: "Chats", icon: MessagesSquare },
  { id: "people", label: "People", icon: Users },
  { id: "requests", label: "Requests", icon: UserPlus },
] as const;
type Rail = (typeof COMMUNITY_TABS)[number]["id"];

const ROW =
  "flex w-full items-start gap-3 rounded-2xl px-3 py-3.5 text-start text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent";

const CONTACT_CARD = cn(ROW, "chat-contact-card chat-result relative");

const loadingLabels = {
  threads: "Loading chats",
  people: "Loading people",
  incoming: "Loading incoming requests",
  outgoing: "Loading sent requests",
};

function ChatListSkeleton({ variant }: { variant: keyof typeof loadingLabels }) {
  const outgoing = variant === "outgoing";
  const rows = variant === "incoming" || outgoing ? 2 : 4;
  return (
    <div role="status" className="motion-reduce:[&_.skeleton]:animate-none motion-reduce:[&_.skeleton::after]:animate-none">
      <span className="sr-only">{loadingLabels[variant]}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true" className={cn(ROW, "items-center")}>
          <Skeleton className={outgoing ? "size-2 shrink-0 rounded-full" : "size-11 shrink-0 rounded-2xl"} />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={cn("h-3", index % 2 ? "w-1/2" : "w-2/3")} />
            <Skeleton className={outgoing ? "h-2 w-10" : "h-2 w-3/4"} />
            {variant === "incoming" && <div className="flex gap-2"><Skeleton className="h-7 w-14 rounded-lg" /><Skeleton className="h-7 w-14 rounded-lg" /></div>}
          </div>
          {variant !== "incoming" && <Skeleton className={variant === "threads" ? "h-2 w-8" : "h-8 w-16 rounded-lg"} />}
        </div>
      ))}
    </div>
  );
}

function EmptyRequests({ direction }: { direction: "incoming" | "outgoing" }) {
  const incoming = direction === "incoming";
  return (
    <div className="chat-result flex flex-col items-center gap-2 px-3 py-4 text-center">
      <div aria-hidden="true" className="relative h-16 w-28 text-accent">
        <span className="absolute inset-x-5 bottom-0 h-12 -rotate-6 rounded-[50%] bg-accent/10" />
        {incoming ? <>
          <MailOpen className="absolute bottom-1 left-8 size-11 -rotate-6 fill-background" strokeWidth={1.4} />
          <Music2 className="absolute right-6 top-0 size-5 rotate-12" strokeWidth={1.6} />
        </> : <>
          <span className="absolute bottom-3 left-4 h-5 w-11 -rotate-12 rounded-b-full border-b-2 border-dashed border-accent/50" />
          <Send className="absolute right-5 top-2 size-10 -rotate-6 fill-background" strokeWidth={1.4} />
        </>}
      </div>
      <p className="text-xs text-muted">{incoming ? "Nobody is waiting." : "You have not asked anyone yet."}</p>
    </div>
  );
}

function EmptyChats({ onFindPeople }: { onFindPeople: () => void }) {
  return (
    <div className="chat-result flex min-h-[min(58dvh,26rem)] flex-col items-center justify-center gap-4 px-4 py-8 text-center">
      <div aria-hidden="true" className="pointer-events-none relative h-24 w-36 select-none">
        <div className="absolute bottom-1 left-4 h-3 w-28 rounded-[50%] bg-foreground/5" />
        <div className="absolute end-3 top-4 grid size-[4.25rem] place-items-center rounded-full border border-white/15 bg-zinc-800">
          <div className="grid size-14 place-items-center rounded-full border border-white/15">
            <div className="grid size-11 place-items-center rounded-full border border-white/15">
              <span className="grid size-5 place-items-center rounded-full bg-accent"><span className="size-1 rounded-full bg-zinc-800" /></span>
            </div>
          </div>
        </div>
        <div className="absolute start-3 top-6 grid h-14 w-[4.5rem] -rotate-6 place-items-center rounded-2xl rounded-bl-sm border border-accent/30 bg-accent-soft text-accent-soft-foreground shadow-sm">
          <Music2 className="size-7" strokeWidth={1.7} />
        </div>
        <div className="absolute end-2 top-1 flex h-6 w-10 rotate-6 items-center justify-center gap-1 rounded-full rounded-bl-sm border border-separator bg-surface text-muted">
          <span className="size-1 rounded-full bg-current" /><span className="size-1 rounded-full bg-current" /><span className="size-1 rounded-full bg-current" />
        </div>
      </div>
      <h2 className="text-base font-semibold tracking-tight">No chats yet</h2>
      <Button type="button" onClick={onFindPeople} className="min-h-11 gap-2 rounded-full px-5">
        <Users className="size-4" aria-hidden="true" />Find people
      </Button>
    </div>
  );
}

function OutgoingRequest({ request, onCancel }: { request: RequestItem; onCancel: (id: string) => Promise<void> }) {
  const [canceling, setCanceling] = useState(false);
  return (
    <div className={cn(CONTACT_CARD, "items-center text-muted")}>
      <Avatar person={request.user} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-foreground">{request.user.name}</p>
        <p className="text-[11px]">Pending</p>
      </div>
      <Button variant="outline" size="sm" loading={canceling} aria-label={`Cancel request to ${request.user.name}`}
        onClick={async () => {
          setCanceling(true);
          try { await onCancel(request.id); } finally { setCanceling(false); }
        }}>
        Cancel
      </Button>
    </div>
  );
}

function initials(name: string): string {
  return name.trim().slice(0, 1).toUpperCase() || "?";
}

function formatStamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1_440) return `${Math.round(minutes / 60)}h ago`;
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function dayLabel(value: string): string {
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="px-2.5 pb-2 text-[10px] font-semibold uppercase leading-none tracking-[0.14em] text-muted">
      {children}
    </h2>
  );
}

function Avatar({ person, preview = true }: { person: ChatPerson; preview?: boolean }) {
  return (
    <span className={cn("relative inline-flex size-11 shrink-0 rounded-full", person.online && "ring-2 ring-green-500 ring-offset-2 ring-offset-background")}>
      {person.avatarUrl && preview ? <ImagePreview src={person.avatarUrl} alt={`${person.name}’s profile photo`} title={`${person.name}’s photo`} label={`View ${person.name}’s photo`} width={600} height={600} className="size-11 overflow-hidden rounded-full bg-accent-soft">
        <Image loading="eager" src={person.avatarUrl} alt="" width={88} height={88} className="size-full object-cover" />
      </ImagePreview> : <span className="grid size-11 place-items-center rounded-full bg-accent-soft text-sm font-semibold text-foreground">
        {person.avatarUrl ? <Image loading="eager" src={person.avatarUrl} alt="" width={88} height={88} className="size-11 rounded-full object-cover" /> : initials(person.name)}
      </span>}
      {!person.online && <span aria-hidden="true" className="pointer-events-none absolute bottom-0.5 end-0.5 size-1.5 rounded-full bg-red-500 ring-2 ring-background" />}
      <span className="sr-only">{person.online ? "Online" : "Offline"}</span>
    </span>
  );
}

/**
 * The community room: who asked to talk, the threads you have, and everyone
 * else on the dock, with signed media attachments scoped to accepted threads.
 */
export function ChatPanel() {
  const { user } = useAuth();
  const {
    chatOpen,
    closeChat,
    connected,
    historyState,
    inboxLoading,
    peopleLoading,
    peopleError,
    error,
    safetyNotice,
    conversations,
    requests,
    people,
    peopleQuery,
    activeConversation,
    activeId,
    messages,
    olderLoading,
    typingUsers,
    onlineIds,
    searchPeople,
    selectConversation,
    loadOlder,
    revealMessage,
    sendText,
    retryMessage, cancelUpload, changeMessage, clearChat, blockChat, removeContact,
    askToChat,
    cancelRequest,
    respondTo,
    reportTyping,
    reportTypingStop,
  } = useCommunity();

  const [optionsFor, setOptionsFor] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const [threadOptions, setThreadOptions] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const threadMenuButton = useRef<HTMLButtonElement>(null);
  const [reply, setReply] = useState<MessageItem | null>(null);
  const selectedMessage = messages.find(message => message.id === optionsFor?.id);
  const replyTarget = reply?.conversationId === activeId ? messages.find(message => message.id === reply.id && !message.deleted) ?? null : null;
  const [rail, setRail] = useState<Rail>("threads");
  const [drafts, setDrafts] = useState<ChatDrafts>({});
  useDeferAppUpdate(Object.values(drafts).some(queue => queue.length > 0));
  const draftKey = user && activeId ? `${user.id}:${activeId}` : null;
  const draft = draftKey ? drafts[draftKey]?.[0] : undefined;
  const setDraft = useCallback((text: string) => {
    if (draftKey) setDrafts(previous => updateDraft(previous, draftKey, text));
  }, [draftKey]);
  const restoreDraft = useCallback((text: string, notice: string) => {
    if (draftKey) setDrafts(previous => updateDraft(previous, draftKey, text, notice));
  }, [draftKey]);
  const [threadQuery, setThreadQuery] = useState("");
  const [requestQuery, setRequestQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchLabel = rail === "people" ? "Find another listener" : rail === "requests" ? "Search requests" : "Search your chats";
  const searchValue = rail === "people" ? peopleQuery : rail === "requests" ? requestQuery : threadQuery;
  const setSearchValue = rail === "people" ? searchPeople : rail === "requests" ? setRequestQuery : setThreadQuery;
  const closeSearch = () => {
    setSearchValue("");
    setSearchOpen(false);
    requestAnimationFrame(() => searchButton.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    if (chatOpen && searchOpen) searchInput.current?.focus({ preventScroll: true });
  }, [chatOpen, searchOpen]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pinnedRef = useRef(true);
  const previousThreadRef = useRef<string | null>(null);
  const olderAnchorRef = useRef<{ height: number; top: number } | null>(null);
  const [askBusy, setAskBusy] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const scrollingToReply = useRef(false);
  const jumpController = useRef<AbortController | null>(null);
  const pendingJump = useRef<{ id: string; conversationId: string } | null>(null);
  const highlight = useRef<{ node: HTMLElement; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [jumpStatus, setJumpStatus] = useState<{ conversationId: string; loading: boolean; error?: string } | null>(null);
  useEffect(() => () => {
    jumpController.current?.abort(); pendingJump.current = null; scrollingToReply.current = false;
    if (highlight.current) { clearTimeout(highlight.current.timer); highlight.current.node.removeAttribute("data-reply-highlight"); }
  }, [activeId, chatOpen]);

  const jumpToReply = async (messageId: string) => {
    if (!activeId) return;
    jumpController.current?.abort();
    const controller = new AbortController(); jumpController.current = controller;
    pendingJump.current = { id: messageId, conversationId: activeId };
    scrollingToReply.current = true; pinnedRef.current = false; olderAnchorRef.current = null;
    setJumpStatus({ conversationId: activeId, loading: true });
    try {
      const found = await revealMessage(messageId, controller.signal);
      if (controller.signal.aborted) return;
      if (!found) { scrollingToReply.current = false; pendingJump.current = null; setJumpStatus(null); return; }
      setJumpStatus({ conversationId: activeId, loading: false });
    } catch (cause) {
      if (controller.signal.aborted) return;
      scrollingToReply.current = false; pendingJump.current = null;
      setJumpStatus({ conversationId: activeId, loading: false, error: userMessage(cause, "Couldn't find the original message.") });
    }
  };
  useEffect(() => {
    const jump = pendingJump.current;
    const scroll = scrollRef.current;
    if (!jump || jump.conversationId !== activeId || !scroll) return;
    const target = Array.from(scroll.querySelectorAll<HTMLElement>("[data-message-id]")).find(node => node.dataset.messageId === jump.id);
    if (!target) return;
    pendingJump.current = null;
    if (highlight.current) { clearTimeout(highlight.current.timer); highlight.current.node.removeAttribute("data-reply-highlight"); }
    const box = target.getBoundingClientRect(); const viewport = scroll.getBoundingClientRect();
    scroll.scrollTo({ top: Math.max(0, scroll.scrollTop + box.top - viewport.top - Math.max(16, (scroll.clientHeight - box.height) / 2)), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    target.focus({ preventScroll: true }); target.setAttribute("data-reply-highlight", "true");
    highlight.current = { node: target, timer: setTimeout(() => { target.removeAttribute("data-reply-highlight"); scrollingToReply.current = false; }, 2200) };
  }, [activeId, messages, jumpStatus]);

  // Native dialog contains focus and leaves the audio player mounted behind it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!chatOpen || !dialog) return;
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    const viewport = window.visualViewport;
    const resize = () => {
      dialog.style.height = `${viewport?.height ?? window.innerHeight}px`;
      dialog.style.top = `${viewport?.offsetTop ?? 0}px`;
      dialog.style.bottom = "auto";
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
      document.body.style.overflow = overflow;
    };
  }, [chatOpen]);

  const unreadThreads = useMemo(
    () => conversations.reduce((total, thread) => total + thread.unread, 0),
    [conversations]
  );

  /* Stay pinned to the newest message unless the reader has scrolled up to
     look at history — yanking them down mid-read is worse than a quiet update. */
  useEffect(() => {
    if (!chatOpen || !activeId) return;
    const node = scrollRef.current;
    if (!node) return;
    const anchor = olderAnchorRef.current;
    if (scrollingToReply.current) return;
    if (previousThreadRef.current !== activeId) {
      node.scrollTop = node.scrollHeight;
      pinnedRef.current = true;
      olderAnchorRef.current = null;
    } else if (anchor && !olderLoading) {
      node.scrollTop = anchor.top + node.scrollHeight - anchor.height;
      olderAnchorRef.current = null;
    } else if (pinnedRef.current && !anchor) node.scrollTop = node.scrollHeight;
    previousThreadRef.current = activeId;
  }, [messages, chatOpen, activeId, typingUsers.length, olderLoading]);

  const onScroll = useCallback(() => {
    const node = scrollRef.current;
    if (node && !scrollingToReply.current) pinnedRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 100;
  }, []);

  const typingLabel = useMemo(() => {
    if (!typingUsers.length) return null;
    const names = typingUsers
      .map((id) => activeConversation?.user.id === id ? activeConversation.user.name : null)
      .filter(Boolean);
    if (!names.length) return "typing…";
    return `${names[0]} ${names.length > 1 ? "and others are" : "is"} typing…`;
  }, [typingUsers, activeConversation]);

  const grouped = useMemo(() => {
    const out: Array<{ day: string; rows: MessageItem[] }> = [];
    for (const message of messages) {
      const label = dayLabel(message.createdAt);
      const bucket = out[out.length - 1];
      if (bucket && bucket.day === label) bucket.rows.push(message);
      else out.push({ day: label, rows: [message] });
    }
    return out;
  }, [messages]);

  if (!chatOpen) return null;

  const matchesRequest = (request: RequestItem) => request.user.name.toLowerCase().includes(requestQuery.trim().toLowerCase());
  const railCounts: Record<Rail, number> = {
    threads: unreadThreads,
    people: 0,
    requests: requests.incoming.length,
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label="ZYRAVA community chat"
      onCancel={(event) => {
        event.preventDefault();
        if (searchOpen && !activeId) closeSearch();
        else if (activeId) selectConversation(null);
        else closeChat();
      }}
      className="community-dialog fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none border-0 bg-background p-0 text-foreground"
    >
    <div className="winter-sky" aria-hidden="true" />
    <div className="community-shell flex h-full min-h-0 flex-col">
      {error ? (
        <p className="flex-none border-b border-dock-line bg-danger-soft/40 px-4 py-2 text-[12px] text-danger">
          {error}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {/* Rail */}
        <section
          className={cn(
            "community-list min-h-0 w-full flex-col border-e border-dock-line md:flex md:w-[22rem]",
            activeId ? "hidden" : "flex"
          )}
        >
          <Tabs selectedKey={rail} onSelectionChange={key => setRail(key as Rail)} className="min-h-0 flex-1 gap-0">
            <div className="shrink-0 px-2 pt-3 sm:px-3">
              <div className="chat-nav" data-searching={searchOpen}>
                <div className="chat-nav-sections" inert={searchOpen} aria-hidden={searchOpen}>
                  <button type="button" onClick={closeChat} aria-label="Back to music" title="Back to music" className="chat-nav-action">
                    <Icon name="chevron-right" className="size-5 rotate-180" />
                  </button>
                  <Tabs.List aria-label="Community sections" className="chat-tab-list" data-section={rail}>
                    {COMMUNITY_TABS.map(({ id, label, icon: TabIcon }) => (
                      <Tabs.Tab key={id} id={id} aria-label={railCounts[id] ? `${label} (${railCounts[id]})` : label} className="chat-nav-tab">
                        <TabIcon aria-hidden="true" className="size-[18px] shrink-0" />
                        <span aria-hidden="true" className="chat-tab-label">{label}</span>
                        {railCounts[id] > 0 && <span className="chat-tab-count">{railCounts[id] > 99 ? "99+" : railCounts[id]}</span>}
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                  <button ref={searchButton} type="button" onClick={() => setSearchOpen(true)} aria-label="Search" aria-expanded={searchOpen} className="chat-nav-action">
                    <Icon name="search" className="size-5" />
                  </button>
                </div>
                <div className="chat-nav-search" inert={!searchOpen} aria-hidden={!searchOpen}>
                  <Icon name="search" className="size-5 shrink-0" />
                  <input ref={searchInput} type="search" aria-label={searchLabel} placeholder={searchLabel} value={searchValue}
                    onChange={event => setSearchValue(event.target.value)}
                    onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeSearch(); } }} />
                  <button type="button" onClick={closeSearch} aria-label="Close search" className="chat-nav-action"><X className="size-5" /></button>
                </div>
              </div>
              <span role="status" className="mt-1 block pe-2 text-end text-[11px] text-muted">{connected ? "Connected" : "Connecting"}</span>
            </div>

          <Tabs.Panel id={rail} className="dock-scroll min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
            {rail === "people" ? (
              <div className="flex flex-col gap-2">
                {peopleLoading && (
                  <>
                    <SectionTitle>Find your people</SectionTitle>
                    <ChatListSkeleton variant="people" />
                  </>
                )}
                {people.map((person) => (
                  <div key={person.id} className={CONTACT_CARD}>
                    <Avatar person={person} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{person.name}</p>
                      <p className="truncate text-[11px] text-muted">
                        {person.online
                          ? "Online now"
                          : person.lastSeenAt
                            ? `Last seen ${formatStamp(person.lastSeenAt)}`
                            : "No thread yet"}
                      </p>
                    </div>
                    <div className="flex-none">
                      {person.relation === "conversation" ? (
                        <Button variant="ghost" size="sm" onClick={() => {
                          const thread = conversations.find((item) => item.user.id === person.id);
                          if (thread) selectConversation(thread.id);
                        }}>
                          Open
                        </Button>
                      ) : person.relation === "outgoing" ? (
                        <span className="text-[11px] font-medium text-muted">Request sent</span>
                      ) : person.relation === "incoming" ? (
                        <span className="text-[11px] font-semibold text-brand">Wants to chat</span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          loading={askBusy === person.id}
                          onClick={() => {
                            setAskBusy(person.id);
                            void askToChat(person.id).finally(() => setAskBusy(null));
                          }}
                        >
                          {person.relation === "direct" ? "Message" : "Ask to chat"}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
                {peopleError && <p role="alert" className="px-2.5 py-4 text-sm text-danger">{peopleError}</p>}
                {!people.length && !peopleLoading && !peopleError ? (
                  <p className="chat-result px-2.5 py-6 text-center text-[12px] text-muted">
                    {peopleQuery.trim() ? "No listeners match your search." : "No other listeners here yet. Ask a friend to sign up — the community is only as good as its company."}
                  </p>
                ) : null}
              </div>
            ) : null}

            {rail === "requests" ? (
              <div className="flex flex-col gap-4">
                <section>
                  <SectionTitle>Waiting for you</SectionTitle>
                  {inboxLoading ? <ChatListSkeleton variant="incoming" /> : requests.incoming.some(matchesRequest) ? (
                    requests.incoming.filter(matchesRequest).map((request) => (
                      <div key={request.id} className={CONTACT_CARD}>
                        <Avatar person={request.user} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{request.user.name}</p>
                          <p className="truncate text-[11px] text-muted">
                            Asked {formatStamp(request.createdAt)}
                          </p>
                          <div className="mt-2 flex gap-1.5">
                            <Button
                              size="sm"
                              onClick={() => void respondTo(request.id, true)}
                            >
                              Accept
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void respondTo(request.id, false)}
                            >
                              Decline
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    requestQuery.trim() ? <p className="px-3 py-4 text-xs text-muted">No matching incoming requests.</p> : <EmptyRequests direction="incoming" />
                  )}
                </section>

                <section>
                  <SectionTitle>Asked by you</SectionTitle>
                  {inboxLoading ? <ChatListSkeleton variant="outgoing" /> : requests.outgoing.some(matchesRequest) ? (
                    requests.outgoing.filter(matchesRequest).map((request) => (
                      <OutgoingRequest key={request.id} request={request} onCancel={cancelRequest} />
                    ))
                  ) : (
                    requestQuery.trim() ? <p className="px-3 py-4 text-xs text-muted">No matching outgoing requests.</p> : <EmptyRequests direction="outgoing" />
                  )}
                </section>
              </div>
            ) : null}

            {rail === "threads" ? (
              <div className="flex flex-col gap-1">
                {conversations.length > 0 && !conversations.some((thread) => thread.user.name.toLowerCase().includes(threadQuery.trim().toLowerCase())) ? <p className="px-3 py-6 text-sm text-muted">No chats match “{threadQuery}”.</p> : null}
                {inboxLoading ? <ChatListSkeleton variant="threads" /> : conversations.length ? (
                  conversations.filter((thread) => thread.user.name.toLowerCase().includes(threadQuery.trim().toLowerCase())).map((thread) => (
                    <Button
                      key={thread.id}
                      variant="ghost"
                      onClick={() => selectConversation(thread.id)}
                      aria-current={activeId === thread.id || undefined}
                      className={cn(
                        CONTACT_CARD, "h-auto justify-start whitespace-normal",
                        activeId === thread.id
                          ? "bg-accent-soft text-foreground ring-1 ring-inset ring-accent/20"
                          : "text-muted hover:bg-dock-hover hover:text-foreground"
                      )}
                    >
                      <Avatar person={thread.user} preview={false} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
                            {thread.user.name}
                          </span>
                          <span className="flex-none text-[10px] tabular-nums text-faint-foreground">
                            {formatStamp(thread.updatedAt)}
                          </span>
                        </span>
                        <span className="mt-1 flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-[11.5px]">
                            {thread.lastMessage
                              ? chatPreviewText(thread.lastMessage.text, thread.lastMessage.from === user?.id)
                              : "Say hello"}
                          </span>
                          {thread.unread ? (
                            <span className="grid size-5 flex-none place-items-center rounded-full bg-accent text-[10px] font-bold text-accent-foreground tabular-nums">
                              {thread.unread > 9 ? "9+" : thread.unread}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </Button>
                  ))
                ) : !error ? (
                  <EmptyChats onFindPeople={() => setRail("people")} />
                ) : null}
              </div>
            ) : null}
          </Tabs.Panel>
          </Tabs>
        </section>

        {/* Thread */}
        <section
          className={cn(
            "community-thread relative isolate min-h-0 flex-1 flex-col md:flex",
            activeId ? "flex" : "hidden"
          )}
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 grid select-none place-items-center overflow-hidden text-accent opacity-[0.14] forced-colors:hidden">
            <div className="relative h-32 w-44 sm:scale-125">
              <Headphones className="absolute bottom-2 left-6 size-24 -rotate-12" strokeWidth={1.15} />
              <Music4 className="absolute right-6 top-3 size-8 rotate-12" strokeWidth={1.35} />
              <Music2 className="absolute right-1 top-14 size-5 -rotate-6" strokeWidth={1.5} />
            </div>
          </div>
          {activeConversation ? (
            <>
              <header className="flex flex-none items-center gap-3 border-b border-dock-line bg-background/90 px-4 py-4 sm:px-6">
                <Button
                  variant="ghost" size="icon"
                  onClick={() => selectConversation(null)}
                  aria-label="Back to the list"
                  className="grid size-11 flex-none place-items-center rounded-full bg-surface-secondary text-muted transition-colors hover:bg-dock-hover hover:text-foreground md:hidden"
                >
                  <Icon name="chevron-right" className="size-4 rotate-180" strokeWidth={2} />
                </Button>
                <Avatar person={activeConversation.user} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-foreground">
                    {activeConversation.user.name}
                  </p>
                  <p className="truncate text-[11px] text-muted">
                    {activeConversation.user.online ? "Online now" : activeConversation.user.lastSeenAt
                      ? `Last seen ${formatStamp(activeConversation.user.lastSeenAt)}` : "Offline"}
                  </p>
                </div>
                <Button ref={threadMenuButton} variant="ghost" size="icon" aria-label="Chat options" aria-haspopup="menu" aria-expanded={threadOptions?.id === activeConversation.id} onClick={() => { setOptionsFor(null); setThreadOptions(current => current?.id === activeConversation.id || !threadMenuButton.current ? null : { id: activeConversation.id, anchor: threadMenuButton.current }); }} className="shrink-0 rounded-full"><MoreVertical className="size-5" /></Button>
              </header>

              {jumpStatus?.conversationId === activeId && (jumpStatus.loading || jumpStatus.error) ? <div className="flex flex-none items-center gap-2 border-b border-dock-line bg-surface-secondary px-4 py-2 text-xs text-muted">
                {jumpStatus.loading ? <Loader2 className="size-3.5 animate-spin" /> : null}<p role={jumpStatus.error ? "alert" : "status"} className="flex-1">{jumpStatus.error || "Finding the original message…"}</p><Button variant="ghost" size="icon" aria-label={jumpStatus.loading ? "Cancel finding original message" : "Dismiss reply message notice"} onClick={() => { jumpController.current?.abort(); pendingJump.current = null; scrollingToReply.current = false; setJumpStatus(null); }} className="size-7 rounded-full hover:bg-background"><X className="size-3.5" /></Button>
              </div> : null}
              <div
                ref={scrollRef}
                onScroll={onScroll}
                style={{ overflowAnchor: "none" }}
                className="community-messages min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8"
              >
                {messages.length ? <div className="mb-4 flex justify-center"><Button variant="secondary" size="sm" disabled={olderLoading || jumpStatus?.conversationId === activeId && jumpStatus.loading} onClick={() => {
                  const node = scrollRef.current;
                  if (node) olderAnchorRef.current = { height: node.scrollHeight, top: node.scrollTop };
                  loadOlder();
                }} className="rounded-full px-4 text-xs font-medium text-muted hover:text-foreground">{olderLoading ? "Loading…" : "Earlier messages"}</Button></div> : null}
                {(!messages.length && historyState === "loading" || olderLoading) && (
                  <div role="status" className="mb-4 flex flex-col gap-3">
                    <span className="sr-only">Loading messages</span>
                    <Skeleton className="h-10 w-2/5 self-start rounded-2xl rounded-bl-sm" />
                    <Skeleton className="h-14 w-1/2 self-end rounded-2xl rounded-br-sm" />
                    {!olderLoading && <Skeleton className="h-10 w-1/3 self-start rounded-2xl rounded-bl-sm" />}
                  </div>
                )}
                {grouped.map((group) => (
                  <div key={group.day} className="flex flex-col gap-2.5">
                    <p className="py-2 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-faint-foreground">
                      {group.day}
                    </p>
                    {group.rows.map(message => <MessageBubble key={message.clientId || message.id} message={message} currentUserId={user?.id ?? ""} name={activeConversation.user.name}
                      optionsOpen={optionsFor?.id === message.id} onReplyJump={id => void jumpToReply(id)} onOptions={anchor => { setThreadOptions(null); setOptionsFor(current => current?.id === message.id ? null : { id: message.id, anchor }); }} onRetry={() => retryMessage(message.clientId, restoreDraft)} onCancelUpload={() => cancelUpload(message.clientId)} onMediaLoad={() => { const node = scrollRef.current; if (node && pinnedRef.current) node.scrollTop = node.scrollHeight; }} />)}
                  </div>
                ))}
                {!messages.length && historyState === "ready" && !typingLabel ? (
                  <p className="chat-result pt-8 text-center text-[12px] text-muted">
                    Nothing said yet. Break it — what are you listening to?
                  </p>
                ) : null}
                {typingLabel && <div role="status" className="mt-2 inline-flex items-center gap-1 rounded-2xl rounded-bl-sm bg-surface-secondary px-4 py-3 text-muted">
                  <span className="sr-only">{typingLabel}</span>
                  {[0, 1, 2].map(dot => <span key={dot} aria-hidden="true" className="size-1.5 rounded-full bg-current motion-safe:animate-bounce" style={{ animationDelay: `${dot * 140}ms` }} />)}
                </div>}
              </div>

              {activeConversation.messagingDisabled ? <div className="flex-none border-t border-dock-line p-4 text-center text-sm text-muted">{activeConversation.blockedByMe ? <>You blocked this user. <Button variant="ghost" size="sm" onClick={() => { if (threadMenuButton.current) setThreadOptions({ id: activeConversation.id, anchor: threadMenuButton.current }); }} className="font-semibold text-accent underline">Manage block</Button></> : "Messaging is unavailable in this conversation."}</div> : <MessageComposer key={draftKey} name={activeConversation.user.name}
                safetyNotice={safetyNotice} draft={draft?.text ?? ""} rejection={draft?.notice} setDraft={setDraft} reply={replyTarget} onCancelReply={() => setReply(null)} onSend={(text, attachment) => { const queued = sendText(text, attachment, replyTarget ?? undefined, restoreDraft); if (queued) setReply(null); return queued; }} onTyping={reportTyping} onStopTyping={reportTypingStop} />}
              <AnimatePresence>
                {selectedMessage && optionsFor ? <MessageActions key={`message-${selectedMessage.id}`} anchor={optionsFor.anchor} message={selectedMessage} currentUserId={user?.id ?? ""} disabled={!!activeConversation.messagingDisabled}
                  onReply={() => { setReply(selectedMessage); setOptionsFor(null); }} onChange={action => changeMessage(selectedMessage, action)} onClose={() => setOptionsFor(null)} /> : null}
                {threadOptions?.id === activeConversation.id ? <ConversationActions key={`conversation-${activeConversation.id}`} anchor={threadOptions.anchor} conversation={activeConversation} onRemove={() => removeContact(activeConversation.id)} onBlock={blocked => blockChat(activeConversation.id, blocked)} onClear={async () => { await clearChat(activeConversation.id); setReply(null); }} onClose={() => setThreadOptions(null)} /> : null}
              </AnimatePresence>
            </>
          ) : (
            <div className="hidden flex-1 flex-col items-center justify-center gap-3 px-6 text-center md:flex">
              <span className="grid size-12 place-items-center rounded-2xl bg-surface-secondary text-muted">
                <Icon name="message" className="size-5" strokeWidth={1.9} />
              </span>
              <h2 className="text-2xl font-semibold tracking-tight">Good music. Better company.</h2>
              <p className="max-w-[22rem] text-sm leading-relaxed text-muted">
                {conversations.length
                  ? "Pick a thread to keep the conversation going."
                  : "Choose a listener in People to start a conversation."}
              </p>
              <p className="text-[11px] text-faint-foreground">
                {onlineIds.size} other {onlineIds.size === 1 ? "listener is" : "listeners are"}
                online in your threads
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
    </dialog>
  );
}
