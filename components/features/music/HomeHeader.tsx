"use client";

import { useCustomization } from "@/components/providers/CustomizationProvider";
import { CustomizationAnimation } from "@/components/features/customization/CustomizationAnimation";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";

const PersonalHeaderAnimation = dynamic(
  () => import("./PersonalHeaderAnimation").then((module) => module.PersonalHeaderAnimation),
  { ssr: false, loading: () => null },
);

export function HomeHeader({ title, personal, tabs, search, searchOpen }: {
  title?: string;
  tabs: ReactNode;
  search: ReactNode;
  searchOpen: boolean;
  personal: boolean;
}) {
  const {active}=useCustomization();
  const toolbar = (
    <div className="home-toolbar" data-search-open={searchOpen}>
      <div className="home-toolbar-tabs" inert={searchOpen}>
        {tabs}
      </div>
      {search}
    </div>
  );
  return <>
    <header className="home-tab-header">
      {toolbar}
      {!personal && !active && <h1 className="sr-only">{title ?? "Songs"}</h1>}
    </header>
    {!personal && active ? (
      <header className="home-glass-header customized-home-header mt-3">
        <div className="home-header-bottom">
          <div className="home-header-identity">
            <CustomizationAnimation id={active.config.headerAnimation} className="home-header-animation"/>
            <div className="min-w-0"><h1 className="break-words text-lg font-semibold text-foreground">{active.config.title}</h1>{active.config.wishMessage ? <p className="customization-home-wish">{active.config.wishMessage}</p> : null}<p className="mt-1 break-words text-xs text-muted">Created by {active.creator.name||"ZYRAVA listener"}</p>{active.creator.email?<p className="mt-1 break-words text-xs text-muted">{active.creator.email}</p>:null}</div>
          </div>
        </div>
      </header>
    ) : personal ? (
      <header className="home-glass-header mt-3">
        <div className="home-header-bottom">
          <div className="home-header-identity">
            <div aria-hidden="true" className="home-header-animation motion-reduce:hidden">
              <PersonalHeaderAnimation />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
                Vimitha’s listening room
              </h1>
              <p className="mt-1 text-xs text-muted">Made for you, Baava</p>
            </div>
          </div>
        </div>
      </header>
    ) : null}
  </>;
}
