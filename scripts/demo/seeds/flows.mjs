export default async ({ call }) => {
  const spaces = (await call("GET", "/org/spaces")).json.spaces;
  const common = spaces.find((s) => s.kind === "common")?.spaceId, priv = spaces.find((s) => s.kind === "private")?.spaceId;
  if (!common || (await call("GET", "/flows")).json.flows.length > 0) return;
  const mk = (spaceId, name, trigger, action, cooldownHours = 24) => call("POST", "/flows", { spaceId, name, trigger, action, cooldownHours }, true);
  await mk(common, "Courses automatiques", { kind: "stock_low", params: {} }, { kind: "add_shopping", params: {} });
  await mk(common, "Cuisiner avant péremption", { kind: "food_due_soon", params: { days: 3 } }, { kind: "create_task", params: { title: "Cuisiner : {name}", dueInDays: 1 } });
  await mk(common, "Me prévenir des retards", { kind: "task_overdue", params: { days: 2 } }, { kind: "notify", params: { title: "En retard : {name}" } });
  await mk(priv, "Renouvellements à surveiller", { kind: "schedule_due", params: { days: 14 } }, { kind: "notify", params: { title: "Échéance proche : {name} ({amount} €)" } }, 168);
  await mk(priv, "Dépassement de budget", { kind: "budget_exceeded", params: { percent: 100 } }, { kind: "notify", params: { title: "Budget dépassé : {name} ({spent} € sur {budget} €)" } });
};
