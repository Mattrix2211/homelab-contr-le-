import { useQuickActionsList, useRunQuickAction } from "../api/hooks";
import { ActionButton } from "./ActionButton";
import { Card } from "../ds";

export function QuickActionsPanel() {
  const { data } = useQuickActionsList();
  const runQuickAction = useRunQuickAction();
  const quickActions = data?.quickActions ?? [];

  // Nothing pinned: no empty strip taking room on the page (pinning is done from Administration).
  if (quickActions.length === 0) return null;

  return (
    <Card title="Actions rapides">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {quickActions.map((qa) => (
          <ActionButton
            key={qa.id}
            label={qa.label}
            level={qa.level}
            confirmBody={`Exécuter « ${qa.label} » (${qa.action_key} sur ${qa.target}).`}
            onRun={() => runQuickAction.mutateAsync(qa.id)}
          />
        ))}
      </div>
    </Card>
  );
}
