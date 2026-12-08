// The official renderer stays enabled. Its dev-only widget normally fetches a
// third-party script at module load; keep this workspace offline by default.
export function OpenUIDevtools() {
  return null
}
