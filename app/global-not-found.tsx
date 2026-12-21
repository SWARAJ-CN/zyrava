import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { anekLatin } from "./fonts";
import "./globals.css";

export const metadata: Metadata = { title: "404 · Page not found · Zyrava" };

export default function GlobalNotFound() {
  return (
    <html lang="en" data-theme="dark" className={anekLatin.variable} suppressHydrationWarning>
      <body className="bg-background text-foreground antialiased">
        <ThemeProvider>
          <main className="mx-auto grid min-h-svh w-full max-w-6xl content-center items-center gap-4 px-6 py-8 sm:px-10 md:grid-cols-[1.15fr_1fr] md:gap-12">
            <Image src="/missing-cassette.webp" alt="" width={1024} height={1024} loading="eager"
              sizes="(min-width: 72rem) 35rem, (min-width: 48rem) 48vw, 86vw"
              className="mx-auto h-auto w-full max-w-[min(26rem,52svh)] md:max-w-none" />
            <div className="text-center md:text-start">
              <p className="mb-3 font-mono text-sm font-semibold tracking-widest text-brand">404</p>
              <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">Page not found</h1>
              <p className="mt-3 text-base leading-relaxed text-muted">This link may be out of date or mistyped.</p>
              <Link href="/" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-accent-foreground hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
                <ArrowLeft size={16} aria-hidden /> Back to music
              </Link>
            </div>
          </main>
        </ThemeProvider>
      </body>
    </html>
  );
}
