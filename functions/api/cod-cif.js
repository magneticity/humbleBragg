const COD_CIF_BASE_URL = "https://www.crystallography.net/cod/";

export async function onRequestGet(context) {
  const id = new URL(context.request.url).searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) {
    return new Response("Invalid COD entry id.", { status: 400 });
  }

  const response = await fetch(`${COD_CIF_BASE_URL}${id}.cif`);
  if (!response.ok) {
    return new Response(`Failed to fetch COD CIF (${response.status}).`, { status: 502 });
  }

  const cifText = await response.text();
  return new Response(cifText, {
    headers: {
      "content-type": "chemical/x-cif; charset=utf-8",
      "cache-control": "public, max-age=86400"
    }
  });
}
