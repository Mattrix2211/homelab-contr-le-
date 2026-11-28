import type { AssetKind } from "../../api/assets";

// Description déclarative de chaque type d'actif : libellés, champs du bien, types de relevés et leurs champs.
export interface RecordDef {
  id: string; label: string;
  amount?: "required" | "optional"; amountLabel?: string;
  value?: { label: string; step?: string };
  due?: string; odometer?: boolean; nextKm?: boolean; notePlaceholder?: string;
}
export interface DataField { key: string; label: string; type: "text" | "number" | "euro" | "date" | "year"; required?: boolean; list?: string[] }
export interface KindConfig {
  kind: AssetKind; module: string; title: string; subtitle: string; singular: string; plural: string;
  emptyTitle: string; emptyHint: string; addLabel: string; nameLabel: string; dataFields: DataField[]; records: RecordDef[];
}

export const KINDS: Record<AssetKind, KindConfig> = {
  vehicle: {
    kind: "vehicle", module: "vehicles", title: "Véhicules", subtitle: "Kilométrage, pleins, entretien, assurance et coût de revient", singular: "véhicule", plural: "véhicules",
    emptyTitle: "Aucun véhicule", emptyHint: "Ajoutez votre premier véhicule pour suivre son kilométrage, sa consommation et ses échéances.", addLabel: "Ajouter un véhicule", nameLabel: "Nom du véhicule",
    dataFields: [
      { key: "plate", label: "Immatriculation", type: "text" }, { key: "make", label: "Marque", type: "text" }, { key: "model", label: "Modèle", type: "text" },
      { key: "year", label: "Année", type: "year" }, { key: "purchaseCents", label: "Prix d’achat (€)", type: "euro" },
    ],
    records: [
      { id: "fuel", label: "Plein", value: { label: "Litres", step: "0.01" }, amount: "required", amountLabel: "Montant payé (€)", odometer: true },
      { id: "odometer", label: "Relevé km", value: { label: "Kilométrage (km)", step: "1" } },
      { id: "maintenance", label: "Entretien", amount: "optional", due: "Prochain entretien le", odometer: true, nextKm: true, notePlaceholder: "Vidange, pneus…" },
      { id: "insurance", label: "Assurance", amount: "required", amountLabel: "Prime annuelle (€)", due: "Renouvellement le" },
      { id: "inspection", label: "Contrôle technique", amount: "optional", due: "Prochain contrôle le" },
      { id: "expense", label: "Autre dépense", amount: "required", notePlaceholder: "Péage, parking, lavage…" },
    ],
  },
  pet: {
    kind: "pet", module: "pets", title: "Animaux", subtitle: "Poids, santé, vétérinaire et alimentation", singular: "animal", plural: "animaux",
    emptyTitle: "Aucun animal", emptyHint: "Ajoutez un animal pour suivre son poids, ses vaccins et ses rendez-vous.", addLabel: "Ajouter un animal", nameLabel: "Nom",
    dataFields: [
      { key: "species", label: "Espèce", type: "text", required: true, list: ["Chien", "Chat", "Lapin", "Oiseau", "Autre"] }, { key: "breed", label: "Race", type: "text" },
      { key: "birthDate", label: "Naissance", type: "date" }, { key: "chipId", label: "Puce / tatouage", type: "text" },
    ],
    records: [
      { id: "weight", label: "Pesée", value: { label: "Poids (kg)", step: "0.01" } },
      { id: "vaccine", label: "Vaccin", amount: "optional", due: "Prochain rappel le", notePlaceholder: "CHPPi, rage…" },
      { id: "deworming", label: "Vermifuge", amount: "optional", due: "Prochain vermifuge le" },
      { id: "antiparasitic", label: "Antiparasitaire", amount: "optional", due: "Prochain traitement le" },
      { id: "vet", label: "Vétérinaire", amount: "optional", due: "Prochain rendez-vous le", notePlaceholder: "Motif de la visite" },
      { id: "food", label: "Alimentation", amount: "required", notePlaceholder: "Marque, quantité" },
      { id: "expense", label: "Autre dépense", amount: "required", notePlaceholder: "Jouet, pension, toilettage…" },
    ],
  },
  property: {
    kind: "property", module: "property", title: "Immobilier", subtitle: "Loyers, charges, crédit, travaux, rendement et trésorerie", singular: "bien", plural: "biens",
    emptyTitle: "Aucun bien", emptyHint: "Ajoutez un bien (résidence, location…) pour suivre ses loyers, charges et son rendement.", addLabel: "Ajouter un bien", nameLabel: "Nom du bien",
    dataFields: [
      { key: "address", label: "Adresse", type: "text" }, { key: "purchaseCents", label: "Prix d’achat (€)", type: "euro" }, { key: "valueCents", label: "Valeur estimée (€)", type: "euro" },
    ],
    records: [
      { id: "rent", label: "Loyer reçu", amount: "required", amountLabel: "Loyer encaissé (€)" },
      { id: "charges", label: "Charges", amount: "required", notePlaceholder: "Copropriété, eau…" },
      { id: "loan", label: "Crédit", amount: "required", amountLabel: "Mensualité (€)" },
      { id: "tax", label: "Taxe", amount: "required", notePlaceholder: "Taxe foncière…" },
      { id: "works", label: "Travaux", amount: "required", due: "Échéance / fin prévue", notePlaceholder: "Nature des travaux" },
      { id: "maintenance", label: "Entretien", amount: "optional", due: "Prochain contrôle le", notePlaceholder: "Chaudière, ramonage…" },
      { id: "expense", label: "Autre dépense", amount: "required" },
    ],
  },
};

export const recordLabel = (kind: AssetKind, id: string) => KINDS[kind].records.find((r) => r.id === id)?.label ?? id;
