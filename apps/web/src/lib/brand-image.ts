export function brandImage(path: unknown, kind: "logo" | "favicon") {
  if (typeof path !== "string") return null;
  if (new RegExp(`^/brand/${kind}-[a-f0-9]{64}\\.png$`).test(path)) return path;
  // Existing bundled assets are local to this installation.
  return /^\/images\/(?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|webp|svg|ico)$/i.test(
    path,
  )
    ? path
    : null;
}
