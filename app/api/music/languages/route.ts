/** The web catalogue publishes its language selector in its web player configuration. */
export async function GET() {
  try {
    const response = await fetch("https://www.jiosaavn.com/new-releases", {
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0" },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error();
    const html = await response.text();
    // The surrounding state is JavaScript and can contain dates or undefined.
    // Read only the JSON string array that powers the music language selector.
    const published = html.match(/"supported_languages"\s*:\s*(\[[^\]]*\])/);
    if (!published) throw new Error();
    const values: unknown = JSON.parse(published[1]);
    if (!Array.isArray(values)) throw new Error();
    const languages = [...new Set(values.filter((value): value is string => typeof value === "string" && !!value.trim()))];
    if (!languages.length) throw new Error();
    return Response.json({ languages }, { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } });
  } catch {
    return Response.json({ error: "Catalogue languages are temporarily unavailable." }, { status: 503 });
  }
}
