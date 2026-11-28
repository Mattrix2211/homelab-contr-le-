// Business modules of Master Dashboard. `implemented: false` modules are
// listed honestly as "coming" and cannot be enabled: no fake screens.
export interface ModuleDef {
  id: string;
  label: string;
  description: string;
  implemented: boolean;
}

export const MODULES: ModuleDef[] = [
  { id: "finance", label: "Finances", description: "Comptes, transactions, budgets, abonnements (Actual Budget).", implemented: true },
  { id: "food", label: "Alimentation", description: "Stocks, recettes, planning des repas, courses et scanner (Grocy, Mealie).", implemented: true },
  { id: "organization", label: "Organisation", description: "Tâches, récurrences, rappels d’échéance, projets et jalons (calendrier Apple : à venir).", implemented: true },
  { id: "home", label: "Maison & énergie", description: "Home Assistant, consommation, scénarios.", implemented: false },
  { id: "property", label: "Immobilier", description: "Biens, loyers, charges, crédit, travaux, rendement et trésorerie nette.", implemented: true },
  { id: "vehicles", label: "Véhicules", description: "Kilométrage, pleins et consommation, entretien, assurance, contrôle technique, coût de revient.", implemented: true },
  { id: "pets", label: "Animaux", description: "Poids, vaccins, vermifuges, vétérinaire, alimentation et échéances de santé.", implemented: true },
  { id: "home", label: "Maison & énergie", description: "Pièces, températures, commandes autorisées, consommation et coût, alertes de seuil (Home Assistant).", implemented: true },
  { id: "property", label: "Immobilier", description: "Biens, loyers, crédits, travaux.", implemented: false },
  { id: "vehicles", label: "Véhicules", description: "Kilométrage, entretien, assurances.", implemented: false },
  { id: "pets", label: "Animaux", description: "Santé, poids, rendez-vous.", implemented: false },
  { id: "subscriptions", label: "Abonnements & contrats", description: "Renouvellements et coûts.", implemented: false },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id);
