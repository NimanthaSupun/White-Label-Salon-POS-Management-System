import "server-only";

export function salonApiUrl(path: string) {
  const baseUrl = process.env.API_BASE_URL?.trim();
  if (!baseUrl) return null;
  const url = URL.parse(`${baseUrl.replace(/\/+$/, "")}/${path}`);
  if (!url || !["http:", "https:"].includes(url.protocol)) return null;
  return url;
}
