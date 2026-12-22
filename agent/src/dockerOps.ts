import Dockerode from "dockerode";
import type { Action, Ops, Resolved } from "./server.js";
import { startedAtOf, uptimeSecondsSince } from "./uptime.js";

function mapState(state: string, health?: string): string {
  if (health === "unhealthy") return "degraded";
  if (state === "running") return health === "starting" ? "warning" : "online";
  if (state === "paused") return "warning";
  if (state === "exited" || state === "dead") return "offline";
  return "unknown";
}

export function createDockerOps(socketPath: string): Ops {
  const docker = new Dockerode({ socketPath });
  return {
    async list() {
      const containers = await docker.listContainers({ all: true });
      return Promise.all(
        containers.map(async (c) => {
          let cpuPercent: number | undefined;
          let ramMb: number | undefined;
          let ramLimitMb: number | undefined;
          try {
            const stats: any = await docker.getContainer(c.Id).stats({ stream: false });
            const cpuDelta = stats.cpu_stats.cpu_usage.total_usage - (stats.precpu_stats.cpu_usage?.total_usage ?? 0);
            const systemDelta = stats.cpu_stats.system_cpu_usage - (stats.precpu_stats.system_cpu_usage ?? 0);
            if (systemDelta > 0 && cpuDelta > 0) cpuPercent = (cpuDelta / systemDelta) * (stats.cpu_stats.online_cpus || 1) * 100;
            if (stats.memory_stats?.usage) {
              ramMb = stats.memory_stats.usage / 1024 / 1024;
              ramLimitMb = stats.memory_stats.limit / 1024 / 1024;
            }
          } catch {
            /* stats unavailable right now */
          }
          // the list payload has no StartedAt: one inspect per container gives the current run start and the restart count
          let startedAt: string | null = null;
          let restartCount: number | undefined;
          try {
            const info: any = await docker.getContainer(c.Id).inspect();
            startedAt = startedAtOf(info.State);
            restartCount = typeof info.RestartCount === "number" ? info.RestartCount : undefined;
          } catch {
            /* inspect unavailable right now: uptime stays unknown rather than derived from Created */
          }
          const status = (c as any).Status as string | undefined;
          const health = status?.includes("(healthy)") ? "healthy" : status?.includes("(unhealthy)") ? "unhealthy" : undefined;
          return {
            id: c.Id.slice(0, 12),
            name: c.Names[0]?.replace(/^\//, "") ?? c.Id.slice(0, 12),
            image: c.Image,
            status: mapState(c.State, health),
            state: c.State,
            health,
            uptimeSeconds: c.State === "running" ? uptimeSecondsSince(startedAt, Date.now()) : undefined,
            startedAt: c.State === "running" ? (startedAt ?? undefined) : undefined,
            restartCount,
            cpuPercent,
            ramMb,
            ramLimitMb,
            ports: (c.Ports ?? []).filter((p) => p.PublicPort).map((p) => `${p.PublicPort}:${p.PrivatePort}/${p.Type}`),
            createdAt: new Date(c.Created * 1000).toISOString(),
            // read-only identity facts from the engine's own labels / settings (no host path is exposed)
            stack: (c.Labels?.["com.docker.compose.project"] as string | undefined) || undefined,
            // set by the shipped Compose file on Squale's own services; the backend never offers to interrupt them
            composeService: (c.Labels?.["com.docker.compose.service"] as string | undefined) || undefined,
            squaleRole: (c.Labels?.["com.squale.role"] as string | undefined) || undefined,
            networks: Object.keys(c.NetworkSettings?.Networks ?? {}),
            volumes: (c.Mounts ?? []).map((m: any) => m.Name ?? m.Destination).filter(Boolean),
          };
        })
      );
    },
    async resolve(ref): Promise<Resolved | null> {
      try {
        const info = await docker.getContainer(ref).inspect();
        return { id: info.Id, name: info.Name.replace(/^\//, ""), labels: (info.Config?.Labels ?? {}) as Record<string, string> };
      } catch {
        return null;
      }
    },
    async logs(id, tail) {
      const c = docker.getContainer(id);
      const [info, buffer] = await Promise.all([
        c.inspect(),
        c.logs({ stdout: true, stderr: true, tail, timestamps: true }) as unknown as Promise<Buffer>,
      ]);
      if (info.Config.Tty) return buffer.toString("utf-8");
      let out = "";
      let offset = 0;
      while (offset + 8 <= buffer.length) {
        const size = buffer.readUInt32BE(offset + 4);
        out += buffer.toString("utf-8", offset + 8, offset + 8 + size);
        offset += 8 + size;
      }
      return out || buffer.toString("utf-8");
    },
    async action(id, action: Action) {
      const c = docker.getContainer(id);
      if (action === "start") return c.start();
      if (action === "stop") return c.stop({ t: 10 });
      if (action === "restart") return c.restart({ t: 10 });
      if (action === "pause") return c.pause();
      return c.unpause();
    },
    async inspect(id) {
      const i: any = await docker.getContainer(id).inspect();
      const hs = i.State?.Health;
      return {
        restartCount: i.RestartCount ?? 0, restartPolicy: i.HostConfig?.RestartPolicy?.Name || "no",
        startedAt: i.State?.StartedAt && !i.State.StartedAt.startsWith("0001") ? i.State.StartedAt : null,
        finishedAt: i.State?.FinishedAt && !i.State.FinishedAt.startsWith("0001") ? i.State.FinishedAt : null,
        exitCode: i.State?.Running ? null : (i.State?.ExitCode ?? null), oomKilled: !!i.State?.OOMKilled,
        health: hs ? { status: hs.Status, failingStreak: hs.FailingStreak ?? 0, lastCheckAt: hs.Log?.at(-1)?.End ?? null } : null,
        image: i.Config?.Image, imageId: String(i.Image ?? "").replace("sha256:", "").slice(0, 12),
        memoryLimitMb: i.HostConfig?.Memory ? Math.round(i.HostConfig.Memory / 1048576) : null,
        cpuLimitCores: i.HostConfig?.NanoCpus ? i.HostConfig.NanoCpus / 1e9 : null,
        mounts: (i.Mounts ?? []).map((m: any) => ({ type: m.Type, name: m.Name ?? null, destination: m.Destination, rw: !!m.RW })),
        networks: Object.entries(i.NetworkSettings?.Networks ?? {}).map(([name, n]: [string, any]) => ({ name, ip: n.IPAddress || null })),
        ports: Object.entries(i.NetworkSettings?.Ports ?? {}).flatMap(([p, b]: [string, any]) => (b ?? []).map((x: any) => `${x.HostPort}:${p}`)),
      };
    },
    async usage() {
      const d: any = await docker.df();
      const images: any[] = d.Images ?? [], cache: any[] = d.BuildCache ?? [], vols: any[] = d.Volumes ?? [];
      const unusedImages = images.filter((x) => (x.Containers ?? 0) === 0);
      const unusedVols = vols.filter((v) => (v.UsageData?.RefCount ?? 1) === 0);
      const sum = (a: any[], f: (x: any) => number) => a.reduce((s, x) => s + (f(x) || 0), 0);
      return {
        images: { count: images.length, sizeBytes: sum(images, (x) => x.Size), unusedCount: unusedImages.length, reclaimableBytes: sum(unusedImages, (x) => x.Size),
          unused: unusedImages.slice(0, 20).map((x) => ({ id: String(x.Id).replace("sha256:", "").slice(0, 12), tags: (x.RepoTags ?? []).filter((t: string) => t !== "<none>:<none>"), sizeBytes: x.Size })) },
        buildCache: { count: cache.length, sizeBytes: sum(cache, (x) => x.Size), reclaimableBytes: sum(cache.filter((x) => !x.InUse), (x) => x.Size) },
        volumes: { count: vols.length, sizeBytes: sum(vols, (v) => Math.max(0, v.UsageData?.Size ?? 0)), unusedCount: unusedVols.length, reclaimableBytes: sum(unusedVols, (v) => Math.max(0, v.UsageData?.Size ?? 0)) },
        measuredAt: new Date().toISOString(),
      };
    },
    async imageDigest(ref, repo) {
      try {
        const info = await docker.getImage(ref).inspect();
        const baseName = repo.split("/").pop();
        const match = (info.RepoDigests ?? []).find(
          (d: string) => d.startsWith(`${repo}@`) || d.startsWith(`${baseName}@`) || d.includes(`/${baseName}@`)
        );
        return match ? match.split("@")[1] : null;
      } catch {
        return null;
      }
    },
  };
}
