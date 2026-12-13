// Offline startup must never reflect the previous visitor's cookies or URL.
export const dynamic = "force-static";
export const metadata = { robots: { index: false, follow: false } };

export { default } from "../page";
