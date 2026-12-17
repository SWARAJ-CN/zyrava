import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import styles from "./Privacy.module.css";
import { ArrowLeft } from "lucide-react";
import { AccountReturn } from "./AccountReturn";
import { ZyravaCredit } from "@/components/features/settings/AboutSettings";

export const metadata: Metadata = { title: "Privacy Policy" };

const sections = [
  {
    id: "why-an-account",
    title: "Why do I need an account?",
    text: "When you sign in, we use your email address, phone number or Google sign-in to find your Zyrava account. We save your liked songs and playlists so you can pick up where you left off on another device. We link chat requests, messages and attachments to your account so they reach the right people and you can find your conversations again. Our recommendation algorithm uses the songs you play, finish, skip or like, along with your searches, to suggest music that fits your taste.",
  },
  {
    title: "Your account and devices",
    text: "When you create an account, Zyrava stores your name, email address or phone number, and any profile photo you choose. If you use a password, we store a protected version to check it when you sign in. If you sign in through another service, we use the profile details it shares with us. We save sign-in information on your device so you can stay signed in. Your device list shows when you signed in and which device and browser you used. The map estimates your location from your internet address.",
  },
  {
    title: "Resetting your password",
    text: "If you forget your password, we send a one-time code to the email linked to your account. It expires after 10 minutes. We store a protected version of the code to check what you enter. For up to 30 days, admins can see the account name, recipient and sender addresses, request time, delivery status, incorrect attempt count and reset outcome. The code itself is hidden from admins. Saving a new password ends your previous sessions.",
  },
  {
    title: "Image and voice search",
    text: "When you choose an image or record a short clip, Zyrava processes it on the server. For nearby music, we send audio fingerprints to Shazam. If the full clip has no match, we can also check fingerprints from two shorter sections. For images and spoken searches, we search the music catalogue using text such as song titles, movie names and artist credits. Zyrava compares artwork on the server without sending your image to the catalogue. Crop out unrelated information before uploading. Zyrava does not save the image or recording in your search history.",
  },
  {
    title: "YouTube link search",
    text: "Zyrava uses the video ID to read short sections of public audio on the server. We send audio fingerprints to Shazam to identify the music. If recognition is unavailable or inconclusive, we may send the public video link to AudD. We discard the audio after processing. If you choose to search by title, we may request the public video title from YouTube or Noembed.",
  },
  {
    title: "Listening and discovery",
    text: "Zyrava uses your plays, skips, searches, likes and playlists to keep your library up to date and recommend music. Your device saves your preferences, a copy of your library details and any music you download for offline listening. When you search by link, admins can see the link without tracking parameters, when you searched and the result. We keep this history for up to a year. Signed-in searches are linked to your account. Guest searches are listed anonymously. If you turn on regional tracks, we ask for permission to use your location to find music from your region.",
  },
  {
    title: "Chat, feedback and notifications",
    text: "Zyrava stores chat requests, messages and attachments so the people you chat with can receive them. A service provider stores the files you upload so recipients can open them. When you send feedback, the Zyrava team can see your rating and message along with your name and email. If you turn on notifications, we save a delivery address for your device and use a service provider to send alerts to it.",
  },
  {
    title: "Chat safety",
    text: "Before delivery, our server checks submitted messages, edits and chat uploads, including view-once files. It checks link domains against a threat list and may analyze images, sampled video frames, visible text, QR codes and speech. Automated checks can make mistakes. For blocked content, admins can review the sender, conversation reference, reason and time. Reports expire after 30 days and exclude message text, links, files and transcripts.",
  },
  {
    title: "Visits and service providers",
    text: "To understand how listeners find Zyrava, we record the full address of the page you visit and, when available, the site that sent you there. We also record details about your browser and internet connection and use a code saved on your device to recognise repeat visits. We count views of announcements in your feed. Service providers help us run the app, play music and display maps and media. They receive the requests needed to show the content you open. If you make a payment, a payment provider handles it and Zyrava keeps the payment reference, amount and status.",
  },
  {
    title: "Your choices",
    text: "In Settings, you can update your profile, limit who can find you, sign out individual devices, and turn off notifications for this device. Your browser settings let you revoke location or notification permission and clear locally stored data. To ask about your information or request its correction or deletion, email the Zyrava team.",
  },
];

export default async function PrivacyPage({ searchParams }: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { from } = await searchParams;
  const source = from === "login" || from === "register" ? from : null;
  return (
    <main className={styles.page}>
      {!source && <Link href="/settings" className={styles.back}>
        <ArrowLeft size={16} aria-hidden /> Back to settings
      </Link>}
      <h1 className={styles.title}>Privacy Policy</h1>
      <article className={styles.layout}>
        <div className={styles.art} aria-hidden="true">
          <Image src="/privacy-listener.webp" alt="" width={1024} height={1024}
            sizes="(min-width: 64rem) 28rem, (min-width: 48rem) 35vw, 82vw" />
        </div>
        {sections.map(({ id, title, text }) => (
          <section key={title} id={id} className={styles.section}>
            <h2>{title}</h2>
            <p>{text}</p>
            {id === "why-an-account" && source && <AccountReturn from={source} />}
          </section>
        ))}
        <div className={styles.contact}>
          <a href="mailto:zyrava00@gmail.com" className="inline-flex min-h-11 items-center rounded-lg font-semibold text-brand hover:underline">zyrava00@gmail.com</a>
          <ZyravaCredit />
        </div>
      </article>
    </main>
  );
}
