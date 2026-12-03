import {
  getDiscoverySessionApiKey,
  type DiscoveryBackend,
} from "../discovery/discovery-backends.api";
import { getRegisteredBackends, setRegisteredBackends } from "./active-store";
import type { Backend } from "./types";

/** Naming rule for a backend the deployment's discovery document names. */
export const DISCOVERY_BACKEND_ID_PREFIX = "discovery-";

export function discoveryBackendId(name: string): string {
  return `${DISCOVERY_BACKEND_ID_PREFIX}${name}`;
}

export function isDiscoveryBackend(backend: Pick<Backend, "id">): boolean {
  return backend.id.startsWith(DISCOVERY_BACKEND_ID_PREFIX);
}

function normalizeHost(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

/**
 * Append the deployment's discovered backends to the registry.
 *
 * The discovery document is the deployment-wide source, so a browser needs no
 * manual entry for the slots, the run server, or the governed backend. A
 * backend already registered at the same address keeps its record and its
 * name: `default-local` is the ingress, and a user who edited an entry keeps
 * the edit. Its deployment role still comes from the document, which marks
 * the ingress as the control plane even when it was seeded before the first
 * discovery read. The document shares one session key across every unit, so a
 * seeded entry takes its key from the same source the discovery fetch
 * authenticated with, never from the baked key alone.
 */
export function seedDiscoveryBackends(
  entries: readonly DiscoveryBackend[],
  backends: readonly Backend[],
): Backend[] {
  const sessionApiKey = getDiscoverySessionApiKey() ?? "";
  const known = [...backends];
  const additions: Backend[] = [];
  const roles = new Map<string, string>();

  const recordRole = (backend: Backend, role: string | null | undefined) => {
    if (role && backend.role !== role) roles.set(backend.id, role);
  };

  for (const entry of entries) {
    const host = normalizeHost(entry.url);
    if (!host || !entry.name) continue;
    const id = discoveryBackendId(entry.name);
    const knownById = known.find((backend) => backend.id === id);
    if (knownById) {
      recordRole(knownById, entry.role);
      continue;
    }
    const knownByHost = known.find(
      (backend) => normalizeHost(backend.host) === host,
    );
    if (knownByHost) {
      recordRole(knownByHost, entry.role);
      continue;
    }
    const addition: Backend = {
      id,
      name: entry.name,
      host,
      apiKey: sessionApiKey,
      kind: "local",
      role: entry.role,
    };
    known.push(addition);
    additions.push(addition);
  }

  // Apply a recorded role to both a registered record and an addition: a
  // second document entry can share a host with the first.
  return [...backends, ...additions].map((backend) => {
    const role = roles.get(backend.id);
    return role ? { ...backend, role } : backend;
  });
}

/** Write the seed into the registry. A second call with the same document adds nothing. */
export function seedDiscoveryBackendsIntoRegistry(
  entries: readonly DiscoveryBackend[],
): void {
  const current = getRegisteredBackends();
  const next = seedDiscoveryBackends(entries, current);
  const changed =
    next.length !== current.length ||
    next.some((backend, index) => backend !== current[index]);
  if (changed) setRegisteredBackends(next);
}
