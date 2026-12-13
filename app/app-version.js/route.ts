// Prerender once per deployment. Tabs check the header with HEAD, while the
// service worker imports the script so even a UI-only release updates it.
export const dynamic = "force-static";

export function GET() {
  const build = process.env.NEXT_PUBLIC_APP_BUILD!;
  return new Response(`self.zyravaBuild = ${JSON.stringify(build)};\n`, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-store, must-revalidate",
      "X-Zyrava-Build": build,
    },
  });
}
