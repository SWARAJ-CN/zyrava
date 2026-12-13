"use client";

import PageError from "./error";

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ background: "#101915", color: "white", fontFamily: "system-ui" }}>
        <PageError retry={retry} />
      </body>
    </html>
  );
}
