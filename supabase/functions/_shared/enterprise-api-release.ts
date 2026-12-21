// Missing override defers to the authoritative database release, licence and scope gates.
// Explicit false (or any malformed configured value) continues to fail closed.
export function runtimeOverrideAllows(value: string | undefined): boolean {
  return value === undefined || value === "true";
}
