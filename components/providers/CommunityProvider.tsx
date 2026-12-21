"use client";

import { userMessage } from "@/lib/user-error";
import { chatPreviewText } from "@/lib/chat-stickers";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { loadReplyHistory } from "@/lib/community-reply-navigation";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ApiError, ChatSafetyError, scanUnavailableNotice } from "@/lib/api";
import { CHAT_CHECK_PROGRESS, uploadMedia, discardMedia, fileKind, retryMediaRequest, temporaryMediaFailure, type ChatFile, type MediaAttachment } from "@/lib/media";
import { useAuth } from "@/components/providers/AuthProvider";
import { useDeferAppUpdate } from "@/components/providers/PwaProvider";
import { createOnlineNoticeGate, ONLINE_NOTICE, OPEN_COMMUNITY_MESSAGE } from "@/lib/community-online-notice";
import { createMessageChime } from "@/lib/message-chime";
import { mergeMessage, applyReadReceipt, applyMessageChange, removeMessage, withMessagePreview } from "@/lib/community-messages";
import { useToast } from "@/components/providers/ToastProvider";
import {
  mutateMessage, removeChatContact, clearConversation, blockConversation, type MessageAction,
  MAX_CHAT_MESSAGE,
  fetchInbox,
  fetchMessages,
  fetchPeople,
  fetchSummary,
  markConversationRead,
  newClientId,
  postMessage,
  cancelChatRequest,
  respondToRequest,
  sendChatRequest,
  type ChatPerson,
  type ConversationItem,
  type MessageItem,
  type RequestItem,
  type ReadReceipt,
} from "@/lib/community";
import {
  connectCommunity,
  disconnectCommunity,
  emitTyping,
  onCommunityEvent,
  onCommunityStatus,
} from "@/lib/socket";

type RestoreDraft = (text: string, notice: string) => void;

/** How long a partner's "typing…" survives after their last keystroke. */
const TYPING_TTL = 4_000;

/** Only this many keystroke reports leave the tab per second. */
const TYPING_MIN_MS = 1_500;

type MessageMap = Record<string, MessageItem[]>;

type Inbox = { incoming: RequestItem[]; outgoing: RequestItem[] };

/*
 * Empty shapes live at module scope so a signed-out tab hands consumers the
 * same reference every render, and an account switch cannot paint the
 * previous member's threads while the new reads are in flight.
 */
const NO_INBOX: Inbox = { incoming: [], outgoing: [] };
const NO_TYPING: string[] = [];
const NO_BUBBLES: MessageItem[] = [];
const NO_THREADS: ConversationItem[] = [];
const NO_PEOPLE: ChatPerson[] = [];
const NO_IDS: Set<string> = new Set();
const NO_MAP: MessageMap = {};

interface CommunityContextValue {
  chatOpen: boolean;
  messageSoundEnabled: boolean;
  toggleMessageSound: () => void;
  /** Unread messages plus requests waiting on an answer. */
  badge: number;
  connected: boolean;
  loading: boolean;
  inboxLoading: boolean;
  peopleLoading: boolean;
  peopleError: string | null;
  error: string | null;
  safetyNotice: string | null;
  conversations: ConversationItem[];
  requests: { incoming: RequestItem[]; outgoing: RequestItem[] };
  people: ChatPerson[];
  peopleQuery: string;
  activeId: string | null;
  activeConversation: ConversationItem | null;
  messages: MessageItem[];
  olderLoading: boolean;
  historyState: "loading" | "ready" | "error";
  typingUsers: string[];
  onlineIds: Set<string>;
  openChat: () => void;
  closeChat: () => void;
  searchPeople: (query: string) => void;
  selectConversation: (conversationId: string | null) => void;
  loadOlder: () => void;
  revealMessage: (messageId: string, signal: AbortSignal) => Promise<boolean>;
  sendText: (text: string, file?: ChatFile, reply?: MessageItem, restore?: RestoreDraft) => boolean;
  cancelUpload: (clientId: string) => void;
  changeMessage: (message: MessageItem, action: MessageAction) => Promise<void>;
  removeContact: (conversationId: string) => Promise<void>;
  clearChat: (conversationId: string) => Promise<void>;
  blockChat: (conversationId: string, blocked: boolean) => Promise<void>;
  retryMessage: (clientId: string, restore?: RestoreDraft) => void;
  askToChat: (userId: string) => Promise<void>;
  cancelRequest: (requestId: string) => Promise<void>;
  respondTo: (requestId: string, accept: boolean) => Promise<void>;
  reportTyping: () => void;
  reportTypingStop: () => void;
}

const CommunityContext = createContext<CommunityContextValue | null>(null);

export function CommunityProvider({ children }: { children: ReactNode }) {
  const { user, status, personalExperience } = useAuth();
  const toast = useToast();
  const authenticated = status === "authenticated" && !!user && !personalExperience;

  const [warning, setWarning] = useState<{ conversation: string; message: string; open: boolean } | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messageSoundEnabled, setMessageSoundEnabled] = useState(true);
  const messageSoundEnabledRef = useRef(true);
  const messageChimeRef = useRef<ReturnType<typeof createMessageChime> | null>(null);
  const receivedIdsRef = useRef(new Set<string>());
  const onlineNoticeRef = useRef<ReturnType<typeof createOnlineNoticeGate> | null>(null);
  const openChatActionRef = useRef<() => void>(() => {});
  const pendingCommunityOpenRef = useRef(false);

  useEffect(() => {
    if (!authenticated) return;
    const chime = createMessageChime();
    messageChimeRef.current = chime;
    try { messageSoundEnabledRef.current = localStorage.getItem("zyrava:message-sound") !== "off"; } catch { /* Device storage is optional. */ }
    const timer = window.setTimeout(() => setMessageSoundEnabled(messageSoundEnabledRef.current), 0);
    const unlock = () => { if (messageSoundEnabledRef.current) chime.unlock(); };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      chime.dispose();
      if (messageChimeRef.current === chime) messageChimeRef.current = null;
    };
  }, [authenticated]);

  const toggleMessageSound = useCallback(() => {
    const enabled = !messageSoundEnabledRef.current;
    messageSoundEnabledRef.current = enabled;
    setMessageSoundEnabled(enabled);
    if (enabled) messageChimeRef.current?.unlock();
    else messageChimeRef.current?.stop();
    try { localStorage.setItem("zyrava:message-sound", enabled ? "on" : "off"); } catch { /* Device storage is optional. */ }
  }, []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [requests, setRequests] = useState<{ incoming: RequestItem[]; outgoing: RequestItem[] }>({
    incoming: [],
    outgoing: [],
  });
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [peopleResult, setPeopleResult] = useState<{ owner: string; query: string; error: string | null } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const visibilityVersion = useRef<Record<string, number>>({});
  const [messagesByConversation, setMessagesByConversation] = useState<MessageMap>({});
  const sending = useMemo(() => Object.values(messagesByConversation)
    .some(messages => messages.some(message => message.pending)), [messagesByConversation]);
  useDeferAppUpdate(sending);
  const [historyStates, setHistoryStates] = useState<Record<string, "ready" | "error">>({});
  const uploads = useRef(new Map<string, { draft: ChatFile; preview: string; controller?: AbortController; uploadId?: string }>());
  const [olderLoading, setOlderLoading] = useState(false);
  const [typingPairs, setTypingPairs] = useState<Record<string, string[]>>({});
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [remoteUnread, setRemoteUnread] = useState(0);
  const [remoteRequests, setRemoteRequests] = useState(0);
  const [connected, setConnected] = useState(false);

  /*
   * The account these reads belong to, recorded only once they have landed.
   * Everything the panel renders is gated on it, so logging out or switching
   * account hides the old member's data immediately without a reset pass.
   */
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const currentId = authenticated ? user?.id ?? null : null;
  const ready = currentId !== null && ownerId === currentId;

  /*
   * Socket handlers are bound once, so they read the moving parts from refs
   * instead of closing over a snapshot — otherwise a re-render would either
   * stale the handler or force a resubscribe mid-thread.
   */
  const userIdRef = useRef<string | null>(currentId);
  const conversationsRef = useRef<ConversationItem[]>([]);
  const chatOpenRef = useRef(chatOpen);
  const activeIdRef = useRef<string | null>(activeId);
  const typingTimers = useRef<Map<string, number>>(new Map());
  const lastTypingSent = useRef(0);
  const [peopleRevision, setPeopleRevision] = useState(0);
  const readInFlightRef = useRef(new Set<string>());
  const seenIdsRef = useRef(new Set<string>());

  useEffect(() => {
    const accountUploads = uploads.current;
    userIdRef.current = currentId;
    seenIdsRef.current.clear();
    receivedIdsRef.current.clear();
    onlineNoticeRef.current = currentId ? createOnlineNoticeGate(currentId) : null;
    readInFlightRef.current.clear();
    return () => {
      for (const upload of accountUploads.values()) {
        upload.controller?.abort();
        if (!upload.controller && upload.uploadId) void discardMedia(upload.uploadId);
        URL.revokeObjectURL(upload.preview);
      }
      accountUploads.clear();
      userIdRef.current = null;
    };
  }, [currentId]);
  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const typingFor = useMemo(
    () => (ready && activeId ? typingPairs[activeId] ?? NO_TYPING : NO_TYPING),
    [activeId, ready, typingPairs]
  );

  /* Nothing an earlier account read is allowed to render for this one. */
  const viewConversations = ready ? conversations : NO_THREADS;
  const viewRequests = ready ? requests : NO_INBOX;
  const peopleReady = peopleResult !== null && peopleResult.owner === currentId && peopleResult.query === peopleQuery;
  const viewPeople = peopleReady ? people : NO_PEOPLE;
  const peopleError = peopleReady ? peopleResult.error : null;
  const viewOnlineIds = ready ? onlineIds : NO_IDS;
  const viewMessageMap = ready ? messagesByConversation : NO_MAP;
  const viewActiveId = ready ? activeId : null;

  const setMessagesFor = useCallback((conversationId: string, updater: (list: MessageItem[]) => MessageItem[]) => {
    setMessagesByConversation((current) => ({
      ...current,
      [conversationId]: updater(current[conversationId] ?? []),
    }));
  }, []);

  const receiveReadReceipt = useCallback((receipt: ReadReceipt, readerId: string) => {
    if (!Array.isArray(receipt.messageIds)) return;
    const ownRead = readerId === userIdRef.current;
    receipt.messageIds.forEach((id) => seenIdsRef.current.add(id));
    setMessagesFor(receipt.conversationId, (list) => applyReadReceipt(list, receipt.messageIds, ownRead));
    // A peer reading our messages must never clear our unread incoming messages.
    if (ownRead) {
      setConversations((list) => list.map((thread) => thread.id === receipt.conversationId ? { ...thread, unread: receipt.unread } : thread));
      const owner = userIdRef.current;
      void fetchSummary().then((summary) => {
        if (userIdRef.current === owner) setRemoteUnread(summary.unread);
      }).catch(() => undefined);
    }
  }, [setMessagesFor]);

  // Read only messages loaded into an open, foreground conversation. Resume
  // on focus; being connected or playing music in the background is not Seen.
  useEffect(() => {
    if (!ready || !chatOpen || !viewActiveId) return;
    const owner = currentId;
    const acknowledge = () => {
      if (document.hidden || !document.hasFocus()) return;
      const ids = (viewMessageMap[viewActiveId] ?? [])
        .filter((message) => !message.mine && !message.seen && !message.pending && !message.failed && !readInFlightRef.current.has(message.id))
        .slice(0, 100).map((message) => message.id);
      if (!ids.length) return;
      ids.forEach((id) => readInFlightRef.current.add(id));
      void markConversationRead(viewActiveId, ids).then((receipt) => {
        if (receipt && userIdRef.current === owner) receiveReadReceipt(receipt, owner!);
      }).catch(() => undefined).finally(() => {
        ids.forEach((id) => readInFlightRef.current.delete(id));
      });
    };
    acknowledge();
    window.addEventListener("focus", acknowledge);
    document.addEventListener("visibilitychange", acknowledge);
    return () => {
      window.removeEventListener("focus", acknowledge);
      document.removeEventListener("visibilitychange", acknowledge);
    };
  }, [ready, chatOpen, currentId, viewActiveId, viewMessageMap, connected, receiveReadReceipt]);

  // Reload the visible page after reconnecting so cleared/hidden messages do
  // not reappear from a stale tab cache. Preserve local sends awaiting retry.
  useEffect(() => {
    if (!ready || !chatOpen || !viewActiveId) return;
    const owner = currentId;
    let disposed = false;
    const refresh = () => {
      if (document.hidden) return;
      const version = visibilityVersion.current[viewActiveId] ?? 0;
      const requestedAt = Date.now();
      void fetchMessages(viewActiveId).then((rows) => {
        if (disposed || userIdRef.current !== owner || version !== (visibilityVersion.current[viewActiveId] ?? 0)) return;
        setHistoryStates(states => states[viewActiveId] === "ready" ? states : { ...states, [viewActiveId]: "ready" });
        setMessagesFor(viewActiveId, (list) => rows.reduce((merged, row) => mergeMessage(merged, { ...row, seen: row.seen || seenIdsRef.current.has(row.id) }), list.filter(item => item.pending || item.failed || new Date(item.createdAt).getTime() > requestedAt || rows.some(row => row.id === item.id && (item.revision ?? 0) > (row.revision ?? 0))))
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
      }).catch((cause: Error) => {
        if (disposed || userIdRef.current !== owner) return;
        setHistoryStates(states => states[viewActiveId] ? states : { ...states, [viewActiveId]: "error" });
        setError(userMessage(cause, "That thread will not open."));
      });
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [ready, chatOpen, viewActiveId, currentId, connected, setMessagesFor]);

  const threadRevision = useRef(0);
  const refreshThreads = useCallback(async (owner: string) => {
    const revision = threadRevision.current;
    const { conversations: threads, requests: inbox, summary } = await fetchInbox();
    // A read that lands after an account switch belongs to nobody here.
    if (userIdRef.current !== owner || revision !== threadRevision.current) return threads;
    setConversations(threads);
    setRequests(inbox);
    setRemoteUnread(summary.unread);
    setRemoteRequests(summary.requests);
    setOnlineIds((current) => {
      const next = new Set(current);
      for (const thread of threads) if (thread.user.online) next.add(thread.user.id);
      return next;
    });
    setOwnerId(owner);
    return threads;
  }, []);

  const removePendingRequest = useCallback((requestId: string) => {
    threadRevision.current++;
    setRequests(current => ({
      incoming: current.incoming.filter(request => request.id !== requestId),
      outgoing: current.outgoing.filter(request => request.id !== requestId),
    }));
    setPeopleRevision(version => version + 1);
    const owner = userIdRef.current;
    if (owner && chatOpenRef.current) void refreshThreads(owner).catch(() => undefined);
  }, [refreshThreads]);

  const forgetContact = useCallback((id: string) => {
    threadRevision.current++;
    if (activeIdRef.current === id && window.history.state?.zyravaCommunity?.threadId === id) {
      activeIdRef.current = null;
      window.history.back();
    }
    setConversations(current => current.filter(thread => thread.id !== id));
    setActiveId(current => current === id ? null : current);
    setPeopleRevision(version => version + 1);
  }, []);

  const removeContact = useCallback(async (id: string) => {
    const owner = userIdRef.current;
    await removeChatContact(id);
    if (owner === userIdRef.current) forgetContact(id);
  }, [forgetContact]);

  const addConversation = useCallback((conversation: ConversationItem) => {
    setConversations(current => current.some(thread => thread.id === conversation.id) ? current : [conversation, ...current]);
    const peer = conversation.user.id;
    setPeople(current => current.map(person => person.id === peer ? { ...person, relation: "conversation" } : person));
    setRequests(current => ({
      incoming: current.incoming.filter(request => request.user.id !== peer),
      outgoing: current.outgoing.filter(request => request.user.id !== peer),
    }));
  }, []);

  /* ---------- socket wiring ---------- */

  useEffect(() => {
    if (!authenticated) return;

    const off: Array<() => void> = [];
    // This subscription owns these timers, so its cleanup cancels exactly them.
    const timers = typingTimers.current;

    off.push(onCommunityEvent("people:changed", () => {
      // Ignore thread reads started before the profile or its visibility changed.
      threadRevision.current++;
      setPeopleRevision(version => version + 1);
      const owner = userIdRef.current;
      if (owner && chatOpenRef.current) void refreshThreads(owner).catch(() => undefined);
    }));

    const updatePresence = (update: (user: ChatPerson) => ChatPerson) => {
      function withUser<T extends { user: ChatPerson }>(item: T): T {
        const user = update(item.user);
        return user === item.user ? item : { ...item, user };
      }
      setPeople(current => current.map(update));
      setConversations(current => current.map(withUser));
      setRequests(current => ({
        incoming: current.incoming.map(withUser),
        outgoing: current.outgoing.map(withUser),
      }));
    };

    off.push(
      onCommunityEvent("presence:init", (payload) => {
        const { online, left } = payload as { online: string[]; left?: Record<string, string | null> };
        // A snapshot covers a reconnect or a batch of arrivals. Update open
        // threads and contacts together, without a toast for every arrival.
        onlineNoticeRef.current?.snapshot(online);
        const ids = new Set(online);
        if (userIdRef.current) ids.delete(userIdRef.current);
        setOnlineIds(ids);
        updatePresence(user => {
          const present = ids.has(user.id);
          const lastSeenAt = left?.[user.id] ?? (user.online && !present ? null : user.lastSeenAt);
          return present === user.online && lastSeenAt === user.lastSeenAt
            ? user : { ...user, online: present, lastSeenAt };
        });
      })
    );

    off.push(
      onCommunityEvent("presence:update", (payload) => {
        const { userId, online, lastSeenAt } = payload as {
          userId: string;
          online: boolean;
          lastSeenAt: string | null;
        };
        if (userId === userIdRef.current) return;
        if (!online) onlineNoticeRef.current?.update(userId, false, false);
        setOnlineIds((current) => {
          const next = new Set(current);
          if (online) next.add(userId);
          else next.delete(userId);
          return next;
        });
        updatePresence(user => user.id === userId ? { ...user, online, lastSeenAt } : user);
      })
    );

    // Public presence updates only refresh status. The server sends this
    // separate event to the one account eligible for arrival notices.
    off.push(
      onCommunityEvent("presence:notice", (payload) => {
        const { recipientId, userId } = payload as { recipientId: string; userId: string };
        if (recipientId !== userIdRef.current) return;
        if (!onlineNoticeRef.current?.update(userId, true, chatOpenRef.current && !document.hidden)) return;
        toast.toast({
          ...ONLINE_NOTICE,
          variant: "info",
          action: { label: "Open Community", onPress: () => openChatActionRef.current() },
        });
      })
    );

    off.push(
      onCommunityEvent("message:new", (payload) => {
        const { message, senderName } = payload as { message: MessageItem; senderName?: string };
        const duplicate = receivedIdsRef.current.has(message.id);
        receivedIdsRef.current.add(message.id);
        if (receivedIdsRef.current.size > 256) receivedIdsRef.current.delete(receivedIdsRef.current.values().next().value!);
        setMessagesByConversation((current) => {
          const list = current[message.conversationId] ?? [];
          return { ...current, [message.conversationId]: mergeMessage(list, { ...message, seen: message.seen || seenIdsRef.current.has(message.id) }) };
        });

        // A thread that is not on screen keeps its counter honest.
        const open = chatOpenRef.current && !document.hidden && document.hasFocus();
        const viewing = activeIdRef.current === message.conversationId;
        if (!message.mine && !duplicate) {
          const thread = conversationsRef.current.find((item) => item.id === message.conversationId);
          setConversations(current => current.map(item => {
            const updated = withMessagePreview(item, message);
            return item.id === message.conversationId && (!open || !viewing)
              ? { ...updated, unread: item.unread + 1 }
              : updated;
          }));
          if (!open || !viewing) {
            if (!open) setRemoteUnread((count) => count + 1);
            if (messageSoundEnabledRef.current) messageChimeRef.current?.play();
            const preview = message.viewOnce ? "View-once message" : chatPreviewText(message.text).trim();
            toast.toast({
              title: senderName ?? thread?.user.name ?? "A listener",
              description: preview ? Array.from(preview).slice(0, 120).join("") : message.attachment
                ? { image: "Sent a photo", video: "Sent a video", audio: "Sent audio" }[message.attachment.kind]
                : "New message",
              variant: "info",
            });
          }
        }
      })
    );

    off.push(onCommunityEvent("message:changed", payload => {
      const { message } = payload as { message: MessageItem };
      setMessagesFor(message.conversationId, list => applyMessageChange(list, message));
    }));
    off.push(onCommunityEvent("message:removed", payload => {
      const { conversationId, messageId } = payload as { conversationId: string; messageId: string };
      visibilityVersion.current[conversationId] = (visibilityVersion.current[conversationId] ?? 0) + 1;
      setMessagesFor(conversationId, list => removeMessage(list, messageId));
    }));
    off.push(onCommunityEvent("contact:removed", payload => {
      forgetContact((payload as { conversationId: string }).conversationId);
    }));
    off.push(onCommunityEvent("conversation:cleared", payload => {
      const { conversationId, clearedAt } = payload as { conversationId: string; clearedAt: string };
      visibilityVersion.current[conversationId] = (visibilityVersion.current[conversationId] ?? 0) + 1;
      setMessagesFor(conversationId, list => list.filter(message => message.pending || message.failed || new Date(message.createdAt) > new Date(clearedAt)));
    }));

    off.push(
      onCommunityEvent("conversation:new", (payload) => {
        const { conversation } = payload as { conversation: ConversationItem };
        addConversation(conversation);
        const owner = userIdRef.current;
        void fetchSummary().then(summary => {
          if (owner === userIdRef.current) setRemoteRequests(summary.requests);
        }).catch(() => undefined);
      })
    );

    off.push(
      onCommunityEvent("conversation:update", (payload) => {
        const { conversation } = payload as { conversation: ConversationItem };
        setConversations((current) =>
          current.some((thread) => thread.id === conversation.id)
            ? current.map((thread) => (thread.id === conversation.id ? conversation : thread))
            : [conversation, ...current]
        );
      })
    );

    off.push(
      onCommunityEvent("conversation:read", (payload) => {
        const receipt = payload as ReadReceipt & { readerId: string };
        receiveReadReceipt(receipt, receipt.readerId);
      })
    );

    off.push(
      onCommunityEvent("request:received", (payload) => {
        const { request } = payload as { request: RequestItem };
        setRequests((current) =>
          current.incoming.some((item) => item.id === request.id)
            ? current
            : { ...current, incoming: [request, ...current.incoming] }
        );
        setRemoteRequests((count) => count + 1);
        if (!chatOpenRef.current) toast.toast({ title: request.user.name, description: "New chat request", variant: "info" });
      })
    );

    off.push(onCommunityEvent("request:canceled", payload => {
      const { requestId, recipientId } = payload as { requestId: string; recipientId: string };
      removePendingRequest(requestId);
      if (recipientId === userIdRef.current) setRemoteRequests(count => Math.max(0, count - 1));
    }));
    off.push(
      onCommunityEvent("request:resolved", (payload) => {
        const { requestId } = payload as { requestId: string };
        setRequests((current) => ({
          ...current,
          outgoing: current.outgoing.filter((item) => item.id !== requestId),
        }));
      })
    );

    off.push(
      onCommunityEvent("typing", (payload) => {
        const { conversationId, userId: peerId, isTyping } = payload as {
          conversationId: string;
          userId: string;
          isTyping: boolean;
        };
        const key = `${conversationId}:${peerId}`;
        const timer = timers.get(key);
        if (timer) window.clearTimeout(timer);

        if (!isTyping) {
          timers.delete(key);
          setTypingPairs((current) => ({ ...current, [conversationId]: (current[conversationId] ?? []).filter((id) => id !== peerId) }));
          return;
        }

        setTypingPairs((current) => ({
          ...current,
          [conversationId]: [...new Set([...(current[conversationId] ?? []), peerId])],
        }));
        timers.set(
          key,
          window.setTimeout(() => {
            timers.delete(key);
            setTypingPairs((current) => ({
              ...current,
              [conversationId]: (current[conversationId] ?? []).filter((id) => id !== peerId),
            }));
          }, TYPING_TTL)
        );
      })
    );

    return () => {
      off.forEach((stop) => stop());
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, [authenticated, setMessagesFor, toast, receiveReadReceipt, refreshThreads, forgetContact, removePendingRequest, addConversation]);

  /* ---------- connect / resync ---------- */

  useEffect(() => {
    if (!authenticated || !currentId) {
      disconnectCommunity();
      // Same rhythm as the library: hand the frame back first, then wipe, so
      // logging out never cascades a second render from inside this one.
      const reset = requestAnimationFrame(() => {
        setConnected(false);
        setConversations([]);
        setRequests(NO_INBOX);
        setPeople([]);
        setPeopleResult(null);
        setPeopleQuery("");
        setMessagesByConversation(NO_MAP);
        setHistoryStates({});
        setActiveId(null);
        setTypingPairs({});
        setOlderLoading(false);
        setRemoteUnread(0);
        setRemoteRequests(0);
        setChatOpen(false);
        setLoading(false);
        setError(null);
        setWarning(null);
        setOwnerId(null);
      });
      return () => cancelAnimationFrame(reset);
    }

    connectCommunity();
    // A network which blocks sockets should still get the inbox over REST.
    const sync = () => { void refreshThreads(currentId).catch(() => undefined); };
    const fallback = window.setTimeout(sync, 4000);

    const stopStatus = onCommunityStatus((live) => {
      setConnected(live);
      // A dropped tab can have missed pushes, so the threads are re-read whole.
      if (live) {
        window.clearTimeout(fallback);
        sync();
      }
    });

    return () => {
      window.clearTimeout(fallback);
      stopStatus();
    };
  }, [authenticated, currentId, refreshThreads]);

  /* ---------- actions ---------- */

  const openChat = useCallback(() => {
    if (!currentId) return;
    if (!chatOpenRef.current) {
      window.history.pushState({ ...window.history.state, zyravaCommunity: { threadId: null, owner: currentId } }, "");
    }
    chatOpenRef.current = true;
    setChatOpen(true);
    setLoading(true);
    setError(null);
    void refreshThreads(currentId)
      .catch((cause: Error) => setError(userMessage(cause, "The community is unreachable.")))
      .finally(() => setLoading(false));
  }, [currentId, refreshThreads]);

  useEffect(() => {
    openChatActionRef.current = openChat;
  }, [openChat]);

  const closeChat = useCallback(() => {
    const entry = window.history.state?.zyravaCommunity;
    if (entry) window.history.go(entry.threadId ? -2 : -1);
    chatOpenRef.current = false;
    setChatOpen(false);
    setActiveId(null);
  }, []);

  // The room and its conversation are real Back steps, including Android's
  // system gesture. Preserve Next's history state and the underlying URL.
  useEffect(() => {
    // A reload starts on the music page; do not inherit an orphan overlay entry.
    if (window.history.state?.zyravaCommunity) {
      const state = { ...window.history.state };
      delete state.zyravaCommunity;
      window.history.replaceState(state, "");
    }
    const onBack = () => {
      const entry = window.history.state?.zyravaCommunity;
      const open = Boolean(entry && entry.owner === userIdRef.current && userIdRef.current);
      chatOpenRef.current = open;
      setChatOpen(open);
      setActiveId(open ? entry.threadId : null);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  // A tray notification focuses the existing player, keeping its audio alive.
  // A fresh window consumes the same intent from a non-identifying URL flag.
  useEffect(() => {
    const openRequested = () => {
      if (!currentId) { pendingCommunityOpenRef.current = true; return; }
      pendingCommunityOpenRef.current = false;
      openChat();
    };
    const onNotification = (event: MessageEvent) => {
      if (event.data?.type === OPEN_COMMUNITY_MESSAGE) openRequested();
    };
    navigator.serviceWorker?.addEventListener("message", onNotification);
    const url = new URL(window.location.href);
    if (currentId && (pendingCommunityOpenRef.current || url.searchParams.get("community") === "1")) {
      url.searchParams.delete("community");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
      openRequested();
    }
    return () => navigator.serviceWorker?.removeEventListener("message", onNotification);
  }, [currentId, openChat]);

  const searchPeople = setPeopleQuery;
  useEffect(() => {
    if (!currentId || !chatOpen) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void fetchPeople(peopleQuery).then(rows => {
        if (!active) return;
        setPeople(rows);
        setPeopleResult({ owner: currentId, query: peopleQuery, error: null });
      }).catch((cause: Error) => {
        if (!active) return;
        setPeople([]);
        setPeopleResult({ owner: currentId, query: peopleQuery, error: userMessage(cause, "Could not load listeners.") });
      });
    }, peopleQuery ? 280 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [chatOpen, currentId, peopleQuery, peopleRevision, connected]);

  const selectConversation = useCallback(
    (conversationId: string | null) => {
      const entry = window.history.state?.zyravaCommunity;
      if (entry) {
        if (!conversationId && entry.threadId) window.history.back();
        else if (conversationId && entry.threadId !== conversationId) {
          const state = { ...window.history.state, zyravaCommunity: { threadId: conversationId, owner: userIdRef.current } };
          if (entry.threadId) window.history.replaceState(state, "");
          else window.history.pushState(state, "");
        }
      }
      setActiveId(conversationId);
      if (!conversationId) return;

    },
    []
  );

  const loadOlder = useCallback(() => {
    if (!activeId || olderLoading) return;
    const list = messagesByConversation[activeId] ?? [];
    const firstReal = list.find((item) => !item.pending);
    if (!firstReal) return;

    setOlderLoading(true);
    const owner = userIdRef.current;
    const version = visibilityVersion.current[activeId] ?? 0;
    fetchMessages(activeId, firstReal.createdAt)
      .then((older) => {
        if (!older.length || owner !== userIdRef.current || version !== (visibilityVersion.current[activeId] ?? 0)) return;
        setMessagesFor(activeId, (current) => {
          const known = new Set(current.map((item) => item.id));
          return [...older.filter((item) => !known.has(item.id)).map((item) => ({ ...item, seen: item.seen || seenIdsRef.current.has(item.id) })), ...current];
        });
      })
      .catch(() => undefined)
      .finally(() => setOlderLoading(false));
  }, [activeId, olderLoading, messagesByConversation, setMessagesFor]);

  const revealMessage = useCallback(async (messageId: string, signal: AbortSignal) => {
    if (!activeId || !currentId || signal.aborted) return false;
    const conversationId = activeId;
    const owner = currentId;
    const version = visibilityVersion.current[conversationId] ?? 0;
    const isCurrent = () => !signal.aborted && userIdRef.current === owner && activeIdRef.current === conversationId && version === (visibilityVersion.current[conversationId] ?? 0);
    const rows = await loadReplyHistory(messageId, messagesByConversation[conversationId] ?? [], before => fetchMessages(conversationId, before), isCurrent);
    if (!rows || !isCurrent()) return false;
    if (rows.length) setMessagesFor(conversationId, list => rows.reduce((merged, row) => mergeMessage(merged, { ...row, seen: row.seen || seenIdsRef.current.has(row.id) }), list)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
    return true;
  }, [activeId, currentId, messagesByConversation, setMessagesFor]);

  const deliver = useCallback(
    async (conversationId: string, text: string, clientId: string, attachment?: MediaAttachment, replyTo?: string, viewOnce?: boolean, restore?: RestoreDraft) => {
      const owner = userIdRef.current;
      const upload = uploads.current.get(clientId);
      if (upload?.controller) return false;
      const updateLocal = (patch: Partial<MessageItem>) => {
        setMessagesFor(conversationId, list => list.map(item =>
          item.clientId === clientId && item.id.startsWith("local:") ? { ...item, ...patch } : item
        ));
      };
      try {
        if (upload) {
          const controller = new AbortController();
          upload.controller = controller;
          let progress = -1;
          attachment = await uploadMedia(upload.draft.file, {
            purpose: "chat",
            conversation: conversationId,
            signal: controller.signal,
            resume: upload,
            onWaiting: uploadWaiting => updateLocal({ uploadWaiting }),
            onQueued: uploadQueued => updateLocal({ uploadQueued }),
            onProgress: value => {
              if (!controller.signal.aborted && value > progress) {
                progress = value;
                updateLocal({ uploadProgress: value });
              }
            },
          });
          if (controller.signal.aborted || userIdRef.current !== owner) {
            void discardMedia(attachment.id);
            return false;
          }
          updateLocal({ attachment, uploadProgress: undefined, uploadWaiting: false });
        }
        const send = () => postMessage(conversationId, text, clientId, attachment?.id, replyTo, viewOnce, upload?.controller?.signal);
        const saved = upload?.controller ? await retryMediaRequest(send, {
          signal: upload.controller.signal,
          onWaiting: uploadWaiting => updateLocal({ uploadWaiting, uploadProgress: uploadWaiting ? 100 : undefined }),
        }, "message") : await send();
        if (userIdRef.current !== owner) return false;
        setError(null);
        setMessagesFor(conversationId, current => mergeMessage(current, { ...saved, pending: false, seen: saved.seen || seenIdsRef.current.has(saved.id) }));
        setConversations(current => current.map(thread => withMessagePreview(thread, saved)));
        return true;
      } catch (cause) {
        if (userIdRef.current !== owner || upload?.controller?.signal.aborted) {
          if (upload && attachment?.id) void discardMedia(attachment.id);
          return false;
        }
        if (cause instanceof ChatSafetyError && cause.reason !== "scan_unavailable") {
          setMessagesFor(conversationId, list => list.filter(item => item.id !== "local:" + clientId));
          if (upload) {
            uploads.current.delete(clientId);
            URL.revokeObjectURL(upload.preview);
          }
          if (attachment?.id) void discardMedia(attachment.id);
          setError(null);
          if (text && restore && (cause.reason === "abuse" || cause.reason === "intimate_request")) {
            restore(text, cause.message);
          } else {
            setWarning({ conversation: conversationId, message: cause.message, open: true });
          }
          return false;
        }
        if (upload) upload.controller = undefined;
        updateLocal({ pending: false, failed: true, uploadProgress: undefined, uploadWaiting: false, uploadQueued: false });
        if (cause instanceof ChatSafetyError && cause.reason === "scan_unavailable") {
          toast.toast({ ...scanUnavailableNotice, variant: "error", showProgress: true });
        } else if (attachment?.id && temporaryMediaFailure(cause)) {
          setError("Your file uploaded. Tap retry to finish sending it.");
        } else {
          setError(userMessage(cause, "That message did not send."));
        }
        return false;
      } finally {
        // After approval, a manual send retry uses the attachment on the
        // message. Until then, keep the draft and any completed transfer.
        if (upload && attachment?.id && uploads.current.get(clientId) === upload) {
          uploads.current.delete(clientId);
          URL.revokeObjectURL(upload.preview);
        }
      }
    },
    [setMessagesFor, toast]
  );

  const sendText = useCallback(
    (raw: string, draft?: ChatFile, reply?: MessageItem, restore?: RestoreDraft) => {
      if (raw.length > MAX_CHAT_MESSAGE) return false;
      const text = raw.trim() ? raw : "";
      if ((!text && !draft) || !activeId || !currentId) return false;

      setError(null);
      setWarning(null);
      const clientId = newClientId();
      let attachment: MediaAttachment | undefined;
      if (draft) {
        const kind = fileKind(draft.file);
        const preview = URL.createObjectURL(draft.file);
        uploads.current.set(clientId, { draft, preview });
        attachment = { id: "", kind, url: preview, name: draft.file.name, duration: draft.duration, bytes: draft.file.size, width: 0, height: 0 };
      }
      setMessagesFor(activeId, current => [...current, {
        id: `local:${clientId}`,
        conversationId: activeId,
        from: currentId,
        text,
        attachment,
        viewOnce: draft?.viewOnce,
        uploadProgress: draft ? 0 : undefined,
        reply: reply ? { id: reply.id, from: reply.from, text: reply.text, kind: reply.attachment?.kind ?? null, deleted: false } : null,
        clientId,
        createdAt: new Date().toISOString(),
        mine: true,
        pending: true,
      }]);
      emitTyping(activeId, false);
      lastTypingSent.current = 0;
      void deliver(activeId, text, clientId, undefined, reply?.id, draft?.viewOnce, restore);
      return true;
    },
    [activeId, currentId, deliver, setMessagesFor]
  );

  const cancelUpload = useCallback((clientId: string) => {
    const upload = uploads.current.get(clientId);
    if (!activeId || !upload) return;
    upload.controller?.abort();
    if (!upload.controller && upload.uploadId) void discardMedia(upload.uploadId);
    uploads.current.delete(clientId);
    URL.revokeObjectURL(upload.preview);
    setMessagesFor(activeId, list => list.filter(message => message.clientId !== clientId));
  }, [activeId, setMessagesFor]);

  const retryMessage = useCallback(
    (clientId: string, restore?: RestoreDraft) => {
      if (!activeId) return;
      const failed = (messagesByConversation[activeId] ?? []).find((item) => item.clientId === clientId);
      if (!failed?.failed) return;
      const upload = uploads.current.get(clientId);
      const uploadProgress = upload ? (upload.uploadId ? CHAT_CHECK_PROGRESS : 0) : undefined;
      setError(null);
      setMessagesFor(activeId, (current) =>
        current.map((item) =>
          item.clientId === clientId ? { ...item, pending: true, failed: false, uploadProgress } : item
        )
      );
      void deliver(activeId, failed.text, clientId, failed.attachment ?? undefined, failed.reply?.id, failed.viewOnce, restore);
    },
    [activeId, deliver, messagesByConversation, setMessagesFor]
  );

  const changeMessage = useCallback(async (message: MessageItem, action: MessageAction) => {
    const owner = userIdRef.current;
    const result = await mutateMessage(message.conversationId, message.id, action).catch(cause => {
      if (owner === userIdRef.current && cause instanceof ChatSafetyError && cause.reason !== "scan_unavailable") {
        setWarning({ conversation: message.conversationId, message: cause.message, open: true });
      }
      throw cause;
    });
    if (owner !== userIdRef.current) return;
    if (result.removed) visibilityVersion.current[message.conversationId] = (visibilityVersion.current[message.conversationId] ?? 0) + 1;
    setMessagesFor(message.conversationId, list => result.removed ? removeMessage(list, message.id) : result.message ? applyMessageChange(list, result.message) : list);
    if (owner) void refreshThreads(owner).catch(() => undefined);
  }, [setMessagesFor, refreshThreads]);
  const clearChat = useCallback(async (conversationId: string) => {
    const owner = userIdRef.current;
    const result = await clearConversation(conversationId);
    if (owner !== userIdRef.current) return;
    visibilityVersion.current[conversationId] = (visibilityVersion.current[conversationId] ?? 0) + 1;
    setMessagesFor(conversationId, list => list.filter(message => message.pending || message.failed || new Date(message.createdAt) > new Date(result.clearedAt)));
    if (owner) void refreshThreads(owner).catch(() => undefined);
  }, [setMessagesFor, refreshThreads]);
  const blockChat = useCallback(async (conversationId: string, blocked: boolean) => {
    const owner = userIdRef.current;
    const { conversation } = await blockConversation(conversationId, blocked);
    if (owner !== userIdRef.current) return;
    setConversations(list => list.map(item => item.id === conversationId ? conversation : item));
  }, []);

  const askToChat = useCallback(async (targetId: string) => {
    const owner = userIdRef.current;
    const result = await sendChatRequest(targetId).catch((cause: unknown) => {
      if (owner === userIdRef.current) toast.error("Could not start chat", userMessage(cause, "Try again."));
      return null;
    });
    if (!result || owner !== userIdRef.current) return;
    if (result.status === "accepted" && result.conversation) {
      const conversation = result.conversation;
      addConversation(conversation);
      setPeopleQuery("");
      setPeopleRevision(version => version + 1);
      selectConversation(conversation.id);
      return;
    }
    setPeople((current) =>
      current.map((person) => (person.id === targetId ? { ...person, relation: "outgoing" } : person))
    );
    setRequests((current) =>
      current.outgoing.some((item) => item.id === result.request?.id)
        ? current
        : { ...current, outgoing: [...current.outgoing, ...(result.request ? [result.request] : [])] }
    );
  }, [selectConversation, addConversation, toast]);

  const cancelRequest = useCallback(async (requestId: string) => {
    const owner = userIdRef.current;
    try {
      const { canceled } = await cancelChatRequest(requestId);
      if (owner !== userIdRef.current) return;
      removePendingRequest(requestId);
      toast.toast({ title: canceled ? "Request canceled" : "This request is no longer pending." });
    } catch (cause) {
      if (owner === userIdRef.current) toast.error("Could not cancel request", userMessage(cause, "Try again."));
    }
  }, [removePendingRequest, toast]);

  const respondTo = useCallback(
    async (requestId: string, accept: boolean) => {
      const owner = userIdRef.current;
      const result = await respondToRequest(requestId, accept).catch((cause: unknown) => {
        if (owner === userIdRef.current) {
          if (cause instanceof ApiError && cause.status === 404) removePendingRequest(requestId);
          toast.error("Could not answer request", userMessage(cause, "Try again."));
        }
        return null;
      });
      if (!result || owner !== userIdRef.current) return;
      setRequests((current) => ({
        ...current,
        incoming: current.incoming.filter((item) => item.id !== requestId),
      }));
      setRemoteRequests((count) => Math.max(0, count - 1));

      if (accept && result.conversation) {
        const conversation = result.conversation;
        setConversations((current) =>
          current.some((thread) => thread.id === conversation.id) ? current : [conversation, ...current]
        );
        selectConversation(conversation.id);
      }
      setPeopleRevision(version => version + 1);
    },
    [selectConversation, removePendingRequest, toast]
  );

  const reportTyping = useCallback(() => {
    if (!activeId) return;
    const now = Date.now();
    if (now - lastTypingSent.current < TYPING_MIN_MS) return;
    lastTypingSent.current = now;
    emitTyping(activeId, true);
  }, [activeId]);

  const reportTypingStop = useCallback(() => {
    if (!activeId) return;
    lastTypingSent.current = 0;
    emitTyping(activeId, false);
  }, [activeId]);

  const activeConversation = useMemo(
    () => viewConversations.find((thread) => thread.id === viewActiveId) ?? null,
    [viewConversations, viewActiveId]
  );

  const badge = useMemo(() => {
    if (!ready) return 0;
    if (!chatOpen) return remoteUnread + remoteRequests;
    const unread = viewConversations.reduce((total, thread) => total + thread.unread, 0);
    return unread + viewRequests.incoming.length;
  }, [chatOpen, ready, remoteRequests, remoteUnread, viewConversations, viewRequests.incoming.length]);

  const value = useMemo<CommunityContextValue>(
    () => ({
      chatOpen,
      messageSoundEnabled,
      toggleMessageSound,
      badge,
      connected: ready && connected,
      loading,
      inboxLoading: loading && !ready,
      peopleLoading: chatOpen && !peopleReady,
      peopleError,
      error,
      safetyNotice: warning?.conversation === viewActiveId ? warning.message : null,
      conversations: viewConversations,
      requests: viewRequests,
      people: viewPeople,
      peopleQuery,
      activeId: viewActiveId,
      activeConversation,
      historyState: (viewActiveId && historyStates[viewActiveId]) || "loading",
      messages: viewActiveId ? viewMessageMap[viewActiveId] ?? NO_BUBBLES : NO_BUBBLES,
      olderLoading,
      typingUsers: typingFor,
      onlineIds: viewOnlineIds,
      openChat,
      closeChat,
      searchPeople,
      selectConversation,
      loadOlder,
      revealMessage,
      sendText,
      retryMessage,
      cancelUpload,
      changeMessage, clearChat, blockChat, removeContact,
      askToChat,
      cancelRequest,
      respondTo,
      reportTyping,
      reportTypingStop,
    }),
    [
      activeConversation,
      historyStates,
      badge,
      chatOpen,
      messageSoundEnabled,
      toggleMessageSound,
      connected,
      error,
      loading,
      olderLoading,
      openChat,
      closeChat,
      peopleQuery,
      peopleReady,
      peopleError,
      ready,
      retryMessage,
      cancelUpload,
      changeMessage, clearChat, blockChat, removeContact,
      searchPeople,
      selectConversation,
      sendText,
      loadOlder,
      revealMessage,
      askToChat,
      cancelRequest,
      respondTo,
      reportTyping,
      reportTypingStop,
      typingFor,
      viewActiveId,
      warning,
      viewConversations,
      viewMessageMap,
      viewOnlineIds,
      viewPeople,
      viewRequests,
    ]
  );

  const dismissWarning = () => setWarning(current => current && { ...current, open: false });
  return <CommunityContext.Provider value={value}>
    {children}
    {warning?.open && authenticated && chatOpen && warning.conversation === viewActiveId && (
      <SafetyWarning message={warning.message} onDismiss={dismissWarning} />
    )}
  </CommunityContext.Provider>;
}

// Chat itself is a native modal. A body portal would be inert behind it.
function SafetyWarning({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog ref={ref} aria-labelledby="chat-safety-title" aria-describedby="chat-safety-description"
      onCancel={event => { event.preventDefault(); onDismiss(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl border border-separator bg-surface p-6 text-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm">
      <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-warning/10 text-warning">
        <ShieldAlert aria-hidden className="size-6" />
      </div>
      <h2 id="chat-safety-title" className="text-lg font-semibold tracking-tight">Message blocked</h2>
      <p id="chat-safety-description" className="mt-2 text-sm leading-6">{message}</p>
      <p className="mt-3 text-xs leading-5 text-muted">The other person didn’t receive this. An admin can review the reason for the block.</p>
      <Button onClick={onDismiss} className="mt-5 w-full rounded-full">Back to chat</Button>
    </dialog>
  );
}

export function useCommunity(): CommunityContextValue {
  const context = useContext(CommunityContext);
  if (!context) throw new Error("useCommunity must be used inside CommunityProvider");
  return context;
}
