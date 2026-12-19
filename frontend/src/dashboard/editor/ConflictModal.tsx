import { Modal } from "../../components/Modal";

/** Another device saved this dashboard first. Nothing is overwritten silently: reload theirs, or explicitly keep yours. */
export function ConflictModal({ onReload, onKeep }: { onReload: () => void; onKeep: () => void }) {
  return (
    <Modal title="Tableau modifié ailleurs" onClose={onReload} actions={<>
      <button type="button" className="btn btn--ghost" onClick={onKeep}>Garder mes modifications</button>
      <button type="button" className="btn btn--primary" onClick={onReload}>Recharger la version enregistrée</button>
    </>}>
      <p>Ce tableau a été modifié depuis un autre appareil pendant que vous le personnalisiez.</p>
    </Modal>
  );
}
