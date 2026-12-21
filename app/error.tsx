"use client";

export default function PageError({ retry }: { retry: () => void }) {
  return (
    <main role="alert" style={{ padding: "3rem 1rem", textAlign: "center" }}>
      <h1>We couldn’t load this page.</h1>
      <p>Check your connection and try again.</p>
      <button type="button" onClick={retry} style={{ fontFamily: "inherit", marginTop: 16, padding: "10px 20px", borderRadius: 24, background: "#48cfa8", color: "#101915" }}>
        Try again
      </button>
    </main>
  );
}
