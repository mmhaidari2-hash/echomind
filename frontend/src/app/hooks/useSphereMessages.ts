/**
 * useSphereMessages — the Message Sphere's data (round 12).
 *
 * Loads the same projects + tasks as DelegatedWork (listProjects +
 * listProjectTasks, same 30 s live refresh) and derives the sphere
 * feed from them with messageSphere.ts. Two deliberate separations
 * from DelegatedWork:
 *
 * - This hook NEVER calls taskNotifier.check(). DelegatedWork owns
 *   the notification contract; calling check() from two places
 *   could schedule the same terminal transition twice. The sphere
 *   owns only its own unread badge (seen = viewed in the sphere).
 * - The unread badge counts terminal messages the owner has not
 *   viewed in the sphere yet, not what the notifier announced.
 *
 * Probe hook (test-only, inert in production): when the page sets
 * `window.__echomindTestMessages` to an array of
 * { project: { id, name }, tasks: [...] } BEFORE the load runs, the
 * loader returns that data instead of calling the API. The probe
 * needs it because a headless build has no Clerk session, so the
 * real loader always fails auth there — and the sphere must still
 * be provable end-to-end (open, cycle, tap-to-list). The app itself
 * never sets this global; only the probe's init script does. All
 * ordering / unread / rotation logic under test is the real
 * production code — only the data source is substituted, the same
 * category as the probe's fake MediaRecorder and fake speech
 * plugin.
 */

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useLiveRefresh } from "./useLiveRefresh";
import { isAuthError, listProjects, listProjectTasks } from "@/services/api";
import {
  MESSAGE_SPHERE_SEEN_KEY,
  computeUnreadSphere,
  deriveSphereMessages,
  loadSeenSphereStatuses,
  markSphereSeen,
  saveSeenSphereStatuses,
  type SphereProjectWithTasks,
  type SphereSeenMap,
} from "@/services/messageSphere";
import type { Locale } from "../lib/direction";

function isTestMessages(value: unknown): value is SphereProjectWithTasks[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      (entry as { project?: unknown }).project &&
      typeof (entry as { project: { id?: unknown; name?: unknown } }).project.id === "string" &&
      typeof (entry as { project: { id?: unknown; name?: unknown } }).project.name === "string" &&
      Array.isArray((entry as { tasks?: unknown }).tasks) &&
      ((entry as { tasks: unknown[] }).tasks as unknown[]).every(
        (task) =>
          task &&
          typeof task === "object" &&
          typeof (task as { id?: unknown }).id === "string" &&
          typeof (task as { instruction?: unknown }).instruction === "string" &&
          typeof (task as { status?: unknown }).status === "string",
      ),
  );
}

async function loadSphereSource(): Promise<SphereProjectWithTasks[]> {
  if (typeof window !== "undefined") {
    const test = (window as unknown as { __echomindTestMessages?: unknown })
      .__echomindTestMessages;
    if (isTestMessages(test)) return test;
  }
  const list = await listProjects();
  return Promise.all(
    list.map(async (project) => {
      try {
        return { project, tasks: await listProjectTasks(project.id) };
      } catch {
        return { project, tasks: [] };
      }
    }),
  );
}

export function useSphereMessages(lang: Locale) {
  /** The raw projects + tasks. The feed is DERIVED from this with
      useMemo below — never stored derived: the page mounts with
      locale "en" and only then reads the stored "fa" from
      localStorage, so a feed derived once at load time would stay
      English (the probe caught exactly this: the detail line read
      "Not done — reason: …" while the rest of the sphere was
      Persian). Re-deriving on lang costs nothing and needs no
      refetch. */
  const [source, setSource] = useState<SphereProjectWithTasks[]>([]);
  const messages = useMemo(
    () => deriveSphereMessages(source, lang),
    [source, lang],
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [seen, setSeen] = useState<SphereSeenMap>(() => loadSeenSphereStatuses());

  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await loadSphereSource();
      setUnauthenticated(false);
      setSource(next);
    } catch (caught) {
      setError("load-failed");
      setUnauthenticated(isAuthError(caught));
      setSource([]);
    } finally {
      setLoading(false);
    }
  }, []);

  /* No manual Refresh: the feed revalidates itself, same cadence
     as DelegatedWork. */
  useLiveRefresh(load, { intervalMs: 30_000 });

  /* The unread badge follows the feed + the seen map. */
  useEffect(() => {
    setUnreadCount(computeUnreadSphere(messages, seen).length);
  }, [messages, seen]);

  /** Mark every current message seen (the owner viewed the sphere).
      HomeHub calls this when the sphere opens, and again while it
      stays open — the sphere auto-advances through all of them. */
  const markAllSeen = useCallback(() => {
    setSeen((prev) => {
      const next = markSphereSeen(messages, prev);
      saveSeenSphereStatuses(next);
      return next;
    });
  }, [messages]);

  return {
    messages,
    unreadCount,
    loading,
    error,
    unauthenticated,
    markAllSeen,
    /** Test-only seam: the key, for the probe to reset between
        scenarios (a fresh profile has no seen map anyway). */
    seenKey: MESSAGE_SPHERE_SEEN_KEY,
  };
}
