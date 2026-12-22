"use client";

import PageError from "./error";

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#101915", color: "white" }}>
        <PageError retry={retry} />
      </body>
    </html>
  );
}
