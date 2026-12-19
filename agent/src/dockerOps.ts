import Dockerode from "dockerode";
import type { Action, Ops, Resolved } from "./server.js";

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
          const status = (c as any).Status as string | undefined;
          const health = status?.includes("(healthy)") ? "healthy" : status?.includes("(unhealthy)") ? "unhealthy" : undefined;
          return {
            id: c.Id.slice(0, 12),
            name: c.Names[0]?.replace(/^\//, "") ?? c.Id.slice(0, 12),
            image: c.Image,
            status: mapState(c.State, health),
            state: c.State,
            health,
            uptimeSeconds: c.State === "running" ? Math.max(0, Math.floor(Date.now() / 1000 - c.Created)) : undefined,
            cpuPercent,
            ramMb,
            ramLimitMb,
            ports: (c.Ports ?? []).filter((p) => p.PublicPort).map((p) => `${p.PublicPort}:${p.PrivatePort}/${p.Type}`),
            createdAt: new Date(c.Created * 1000).toISOString(),
            // read-only identity facts from the engine's own labels / settings (no host path is exposed)
            stack: (c.Labels?.["com.docker.compose.project"] as string | undefined) || undefined,
            networks: Object.keys(c.NetworkSettings?.Networks ?? {}),
            volumes: (c.Mounts ?? []).map((m: any) => m.Name ?? m.Destination).filter(Boolean),
          };
        })
      );
    },
    async resolve(ref): Promise<Resolved | null> {
      try {
        const info = await docker.getContainer(ref).inspect();
        return { id: info.Id, name: info.Name.replace(/^\//, "") };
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
