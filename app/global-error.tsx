"use client";

import PageError from "./error";
import { anekLatin } from "./fonts";

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body className={anekLatin.className} style={{ background: "#101915", color: "white" }}>
        <PageError retry={retry} />
      </body>
    </html>
  );
}
