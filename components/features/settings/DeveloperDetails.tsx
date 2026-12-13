"use client";

import { useState } from "react";
import { CodeXml, Heart, Share2 } from "lucide-react";
import { ShareAppModal } from "@/components/features/music/ShareAppModal";
import { Button, buttonClasses } from "@/components/ui/Button";
import { InstagramLink } from "@/components/ui/InstagramLink";
import { SettingsSection } from "./SettingsSection";

export function DeveloperDetails() {
  const [shareOpen, setShareOpen] = useState(false);

  return (
    <SettingsSection title="Developer details" icon={CodeXml}>
      <div className="max-w-prose space-y-3 text-sm leading-relaxed">
        <p>
          Hey! You can call me the <strong className="font-semibold">No-Name Developer</strong>.
          I like keeping my name and face private, so the nickname pretty much picked itself, haha.
        </p>
        <p>
          I’m a software developer based in Kasaragod, Kerala. I love tinkering with all kinds
          of tech, and Zyrava is my side project.
        </p>
        <p>
          I grew up in a middle-class family, so I know how much it means to have good software
          you can use for free. That’s a big part of why I love building open-source projects like this one.
        </p>
        <p>
          I built Zyrava entirely with free tools and open-source software. The server goes to
          sleep when nobody’s using it, so if the app takes a little longer to load, you might
          be the one waking it up!
        </p>
        <p>
          Thanks for using Zyrava and supporting my work.{" "}
          <Heart aria-hidden className="inline size-4 fill-current align-text-bottom text-rose-500" />
        </p>
        <p>
          I’d love to reach more listeners. Know a friend who’s always sending you songs?
          Send them Zyrava this time. Thanks again!
        </p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" className="min-h-11 gap-2 rounded-full" aria-haspopup="dialog" onClick={() => setShareOpen(true)}>
          <Share2 aria-hidden className="size-4" /> Share Zyrava
        </Button>
        <InstagramLink className={buttonClasses("secondary", "md", "min-h-11 gap-2 rounded-full")}>
          Instagram
        </InstagramLink>
      </div>
      {shareOpen && <ShareAppModal artworkVersion={null} onClose={() => setShareOpen(false)} />}
    </SettingsSection>
  );
}
