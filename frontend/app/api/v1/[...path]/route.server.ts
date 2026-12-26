// Passes requests on to our server in backend/, so the browser only ever talks to this site.
// A rewrite in next.config.ts can't do this: it cuts off uploads after 10 MB.
// The name ends in .server.ts so that next.config.ts can leave this out of a site without our server.

const UNAVAILABLE = { error: { code: "unavailable", message: "Our server isn't available right now. Please try again later." } };

async function pass(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const server = process.env.API_URL;
  if (!server) return Response.json(UNAVAILABLE, { status: 503 });
  const path = (await params).path.map(encodeURIComponent).join("/");
  const headers = new Headers();
  for (const name of ["authorization", "content-type"]) if (request.headers.has(name)) headers.set(name, request.headers.get(name)!);
  // The last address was added by the machine nearest to us. A visitor can invent the ones before it.
  const visitor = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (visitor) headers.set("x-forwarded-for", visitor);
  try {
    const answer = await fetch(`${server}/v1/${path}${new URL(request.url).search}`, {
      method: request.method,
      headers,
      body: request.body,
      signal: request.signal, // when the visitor leaves, the server is told
      cache: "no-store",
      ...{ duplex: "half" }, // sends the file on as it arrives, instead of keeping it in memory
    });
    return new Response(answer.body, answer);
  } catch (error) {
    if (!request.signal.aborted) console.error(error);
    return Response.json(UNAVAILABLE, { status: 502 });
  }
}

export { pass as DELETE, pass as GET, pass as POST };
