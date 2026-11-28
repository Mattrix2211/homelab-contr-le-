import { InfoButton } from "../components/InfoButton";
import { useState } from "react";
import { useFinanceArchives, usePurgeArchive, useSystemBackupMutations, useSystemBackups } from "../api/hooks";
import { ConfirmModal } from "./ConfirmModal";
import { EmptyState } from "./EmptyState";
import { useToast } from "../store/toast";

const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1e3))} Ko`);

export function BackupPanel() {
  const { data } = useSystemBackups();
  const m = useSystemBackupMutations();
  const { data: arch } = useFinanceArchives();
  const purge = usePurgeArchive();
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [pass, setPass] = useState("");
  const [restoreFor, setRestoreFor] = useState<string | null>(null);
  const [restorePass, setRestorePass] = useState("");
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [purgeId, setPurgeId] = useState<string | null>(null);
  const sch = data?.schedule;
  const [every, setEvery] = useState<number | null>(null);
  const [keep, setKeep] = useState<number | null>(null);
  const [schedPass, setSchedPass] = useState("");
  const remote = data?.remote;
  const [rf, setRf] = useState<{ url?: string; username?: string; password?: string }>({});

  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 4 }}>Sauvegarde et restauration</div>
      <p className="text-tertiary" style={{ fontSize: 12, marginBottom: 12 }}>
        Une sauvegarde contient la base, les données financières de tous les espaces et le trousseau de secrets, chiffrés par un mot de passe que vous choisissez
        (non conservé pour les sauvegardes manuelles : sans lui, l’archive est irrécupérable).
      </p>

      {data?.pendingRestore && (
        <div className="card" style={{ borderColor: "var(--color-amber)", marginBottom: 12 }}>
          <strong>Restauration prête.</strong> Elle sera appliquée au prochain démarrage ; l’état actuel est conservé pour pouvoir revenir en arrière. Toutes les sessions seront fermées.
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button className="btn btn--sm btn--primary" onClick={() => setConfirmRestart(true)}>Redémarrer et restaurer</button>
            <button className="btn btn--sm btn--ghost" onClick={() => m.cancel.mutate(undefined, { onError: fail })}>Annuler la restauration</button>
          </div>
        </div>
      )}

      <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }} onSubmit={(e) => {
        e.preventDefault();
        m.create.mutate(pass, { onSuccess: () => { setPass(""); push("success", "Sauvegarde créée"); }, onError: fail });
      }}>
        <label className="field" style={{ flex: 1, minWidth: 220 }}>Mot de passe de chiffrement (12 caractères min.)
          <input type="password" autoComplete="new-password" minLength={12} required value={pass} onChange={(e) => setPass(e.target.value)} /></label>
        <button className="btn btn--sm btn--primary" type="submit" disabled={m.create.isPending} style={{ alignSelf: "end" }}>{m.create.isPending ? "Création…" : "Créer une sauvegarde"}</button>
      </form>

      {(data?.backups ?? []).length === 0 ? <EmptyState title="Aucune sauvegarde" /> : (
        <div className="row-list">
          {data!.backups.map((b) => (
            <div className="row" key={b.name} style={{ flexWrap: "wrap", gap: 8 }}>
              <span className="row__primary">{new Date(b.createdAt).toLocaleString("fr-FR")}<div className="row__secondary mono">{b.name} · {size(b.size)}</div></span>
              <a className="btn btn--sm btn--ghost" href={`/api/system-backups/${b.name}/download`}>Télécharger</a>
              {remote?.enabled && <button className="btn btn--sm btn--ghost" disabled={m.sendRemote.isPending} onClick={() => m.sendRemote.mutate(b.name, { onSuccess: (r) => push(r.ok ? "success" : "error", r.ok ? "Copie hors serveur envoyée" : `Échec : ${r.message}`), onError: fail })}>Envoyer hors serveur</button>}
              <button className="btn btn--sm btn--ghost" onClick={() => { setRestoreFor(restoreFor === b.name ? null : b.name); setRestorePass(""); }}>Restaurer…</button>
              <button className="btn btn--sm btn--ghost" onClick={() => m.remove.mutate(b.name, { onError: fail })}>Supprimer</button>
              {restoreFor === b.name && (
                <form style={{ display: "flex", gap: 8, flexBasis: "100%" }} onSubmit={(e) => {
                  e.preventDefault();
                  m.stage.mutate({ name: b.name, passphrase: restorePass }, { onSuccess: (r) => { setRestoreFor(null); push("success", `Archive vérifiée (${r.spaces} espace(s) financier(s)). Confirmez le redémarrage.`); }, onError: fail });
                }}>
                  <input type="password" aria-label="Mot de passe de l’archive" placeholder="Mot de passe de l’archive" required value={restorePass} onChange={(e) => setRestorePass(e.target.value)} style={{ flex: 1 }} />
                  <button className="btn btn--sm btn--primary" type="submit" disabled={m.stage.isPending}>Vérifier</button>
                </form>
              )}
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 16 }}>
        <div className="section-title" style={{ marginBottom: 8 }}>Sauvegarde automatique</div>
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }} onSubmit={(e) => {
          e.preventDefault();
          m.schedule.mutate({ enabled: true, everyHours: every ?? sch?.everyHours ?? 24, keep: keep ?? sch?.keep ?? 7, passphrase: schedPass || undefined }, { onSuccess: () => { setSchedPass(""); push("success", "Planification enregistrée"); }, onError: fail });
        }}>
          <label className="field" style={{ width: 130 }}>Toutes les (h)<input type="number" min={1} max={720} value={every ?? sch?.everyHours ?? 24} onChange={(e) => setEvery(Number(e.target.value))} /></label>
          <label className="field" style={{ width: 130 }}>Conserver<input type="number" min={1} max={60} value={keep ?? sch?.keep ?? 7} onChange={(e) => setKeep(Number(e.target.value))} /></label>
          <label className="field" style={{ flex: 1, minWidth: 200 }}>Mot de passe {sch?.passphraseSet ? "(laisser vide pour conserver)" : ""}
            <input type="password" autoComplete="new-password" minLength={12} required={!sch?.passphraseSet} value={schedPass} onChange={(e) => setSchedPass(e.target.value)} /></label>
          <button className="btn btn--sm btn--primary" type="submit">{sch?.enabled ? "Mettre à jour" : "Activer"}</button>
          {sch?.enabled && <button className="btn btn--sm btn--ghost" type="button" onClick={() => m.schedule.mutate({ enabled: false, everyHours: sch.everyHours, keep: sch.keep }, { onError: fail })}>Désactiver</button>}
        </form>
        <InfoButton title="Mot de passe de sauvegarde">Ce mot de passe est conservé chiffré sur le serveur pour permettre les sauvegardes sans surveillance.</InfoButton>
      </div>

      <div style={{ marginTop: 16 }}>
        <div className="section-title" style={{ marginBottom: 8 }}>Copie hors serveur (WebDAV)</div>
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }} onSubmit={(e) => {
          e.preventDefault();
          m.saveRemote.mutate({ enabled: true, url: rf.url ?? remote?.url ?? "", username: rf.username ?? remote?.username ?? "", password: rf.password || undefined }, { onSuccess: () => { setRf({}); push("success", "Destination enregistrée"); }, onError: fail });
        }}>
          <label className="field" style={{ flex: 2, minWidth: 220 }}>Adresse WebDAV<input required type="url" placeholder="https://nas.local/remote.php/dav/files/moi/sauvegardes" value={rf.url ?? remote?.url ?? ""} onChange={(e) => setRf({ ...rf, url: e.target.value })} /></label>
          <label className="field" style={{ flex: 1, minWidth: 140 }}>Utilisateur<input required autoComplete="off" value={rf.username ?? remote?.username ?? ""} onChange={(e) => setRf({ ...rf, username: e.target.value })} /></label>
          <label className="field" style={{ flex: 1, minWidth: 140 }}>Mot de passe {remote?.passwordSet ? "(inchangé si vide)" : ""}<input type="password" autoComplete="new-password" required={!remote?.passwordSet} value={rf.password ?? ""} onChange={(e) => setRf({ ...rf, password: e.target.value })} /></label>
          <button className="btn btn--sm btn--primary" type="submit">Enregistrer</button>
          {remote?.url && <button className="btn btn--sm btn--ghost" type="button" disabled={m.testRemote.isPending} onClick={() => m.testRemote.mutate(undefined, { onSuccess: (r) => push("success", r.message), onError: fail })}>Tester</button>}
          {remote?.enabled && <button className="btn btn--sm btn--ghost" type="button" onClick={() => m.saveRemote.mutate({ enabled: false, url: remote.url, username: remote.username }, { onError: fail })}>Désactiver</button>}
        </form>
        <InfoButton title="Copie hors serveur">Chaque sauvegarde (manuelle ou automatique) y est copiée, déjà chiffrée : le serveur distant ne voit jamais vos données.</InfoButton>
        {remote?.last && <p role="status" style={{ fontSize: 12, color: remote.last.ok ? "var(--color-green-tech)" : "var(--color-red)" }}>Dernière copie : {remote.last.ok ? "réussie" : "échec"} · {remote.last.message} · {new Date(remote.last.at).toLocaleString("fr-FR")}</p>}
      </div>

      {(arch?.archives ?? []).filter((a) => !a.purgedAt).length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div className="section-title" style={{ marginBottom: 8 }}>Données financières archivées</div>
          <div className="row-list">
            {arch!.archives.filter((a) => !a.purgedAt).map((a) => (
              <div className="row" key={a.id}>
                <span className="row__primary">{a.formerOwner}<div className="row__secondary">{a.reason === "user_deleted" ? "Compte supprimé" : "Retiré du foyer"} · {new Date(a.archivedAt).toLocaleDateString("fr-FR")}</div></span>
                <button className="btn btn--sm btn--ghost" onClick={() => setPurgeId(a.id)}>Supprimer définitivement</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {confirmRestart && <ConfirmModal title="Redémarrer et restaurer ?" body="Le serveur redémarre, remplace les données par celles de la sauvegarde et ferme toutes les sessions. L’état actuel est conservé sur le disque." confirmLabel="Redémarrer" critical onCancel={() => setConfirmRestart(false)}
        onConfirm={() => m.restart.mutate(undefined, { onSuccess: () => { setConfirmRestart(false); push("success", "Redémarrage en cours — reconnectez-vous dans un instant."); }, onError: fail })} />}
      {purgeId && <ConfirmModal title="Supprimer définitivement ces données ?" body="Les comptes, transactions et budgets archivés seront détruits. Cette action est irréversible (seules vos sauvegardes pourraient les contenir)." confirmLabel="Supprimer définitivement" critical onCancel={() => setPurgeId(null)}
        onConfirm={() => purge.mutate(purgeId, { onSuccess: () => setPurgeId(null), onError: fail })} />}
    </div>
  );
}
