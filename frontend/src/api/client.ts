let csrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  csrfToken = token;
}

// Backend error codes -> French messages for toasts/forms. Unknown codes are
// shown as-is so a new backend error is never hidden.
const ERROR_MESSAGES: Record<string, string> = {
  unauthenticated: "Session expirée, reconnectez-vous",
  invalid_credentials: "E-mail ou mot de passe incorrect",
  invalid_input: "Données invalides",
  weak_password: "Nouveau mot de passe trop court (12 caractères minimum)",
  wrong_password: "Mot de passe actuel incorrect",
  same_password: "Le nouveau mot de passe doit être différent",
  too_many_attempts: "Trop de tentatives, réessayez dans quelques minutes",
  insufficient_role: "Droits insuffisants pour cette action",
  csrf_token_invalid: "Session invalide, rechargez la page",
  not_found: "Élément introuvable",
  protected_resource: "Ressource protégée : elle ne peut être ni arrêtée ni redémarrée depuis Squale",
  mandatory_protection: "Protection obligatoire : elle ne peut pas être retirée",
  already_protected: "Cette ressource est déjà protégée",
  permission_required: "Permission dédiée requise : demandez-la à un administrateur",
  proxmox_actions_disabled: "Les actions Proxmox sont désactivées (Administration → Permissions)",
  invalid_guest_ref: "Référence attendue : lxc/<numéro> ou qemu/<numéro>",
  owns_private_data: "Ce compte possède des données financières privées : choisissez de les archiver ou de les supprimer",
  bad_passphrase_or_corrupted: "Mot de passe incorrect ou archive endommagée",
  backup_from_newer_version: "Cette sauvegarde vient d’une version plus récente de l’application",
  backup_hash_mismatch: "Archive altérée : vérification d’intégrité échouée",
  passphrase_too_short: "Mot de passe trop court (12 caractères minimum)",
  finance_forbidden: "Vous n’avez pas le droit d’écrire dans Finances pour cet espace",
  finance_transaction_stays: "La transaction déjà écrite dans Finances reste en place",
  no_due_date: "Ce relevé n’a pas d’échéance",
  already_posted: "Ce relevé est déjà enregistré dans Finances : montant et date ne sont plus modifiables",
  invalid_record_kind: "Type de relevé non pris en charge",
  value_required: "La valeur du relevé est obligatoire",
  amount_required: "Le montant est obligatoire",
  amount_not_allowed: "Ce type de relevé n’a pas de montant",
  value_not_allowed: "Ce type de relevé n’a pas de valeur",
  km_not_allowed: "Kilométrage non applicable à ce relevé",
  food_engine_in_use: "Un autre foyer utilise déjà Grocy et Mealie",
  grocy_unavailable: "Grocy n’est pas configuré (Administration > Intégrations)",
  mealie_unavailable: "Mealie n’est pas configuré (Administration > Intégrations)",
  caldav_unauthorized: "Identifiant ou mot de passe spécifique refusé par le serveur de calendrier",
  caldav_connect_failed: "Serveur de calendrier injoignable",
  caldav_timeout: "Le serveur de calendrier ne répond pas",
  invalid_webhook: "Adresse de webhook Discord invalide",
  trigger_not_permitted: "Vous n’avez pas accès au module du déclencheur",
  action_not_permitted: "Vous n’avez pas les droits d’écriture sur le module de l’action",
  incompatible_action: "Cette action n’est pas compatible avec ce déclencheur",
  home_engine_in_use: "Un autre foyer utilise déjà Home Assistant",
  entity_not_allowed: "Cette entité n’est pas pilotable (non autorisée dans la sélection)",
  command_not_allowed: "Commande non autorisée pour cet appareil",
  setpoint_out_of_range: "Consigne hors limites (5 à 30 °C)",
  entity_not_selected: "Sélectionnez d’abord cette entité dans l’onglet Entités",
  not_commandable: "Ce type d’appareil ne peut pas être piloté",
  home_assistant_unreachable: "Home Assistant est injoignable",
  home_error: "Home Assistant a refusé la demande",
  insufficient_batch_stock: "Pas assez de plats en stock",
  remote_unauthorized: "Identifiants refusés par la destination de sauvegarde",
  remote_disabled: "La copie hors serveur est désactivée",
  read_only: "Vous avez un accès en lecture seule à cet espace",
  invalid_rows: "Certaines lignes du fichier sont illisibles : rien n’a été importé",
  too_many_rows: "Fichier trop volumineux (20 000 lignes maximum)",
  worker_timeout: "Le moteur financier ne répond pas, réessayez",
  scope_restricted: "Accès non autorisé pour ce compte",
  admin_scope_must_be_all: "Un administrateur a toujours un accès complet",
  unknown_action: "Action inconnue",
  email_already_exists: "Cet e-mail est déjà utilisé",
  days_required: "Choisissez au moins un jour",
  time_invalid: "Heure invalide (format HH:MM)",
  empty_window: "L’heure de début et l’heure de fin doivent être différentes",
  timezone_invalid: "Fuseau horaire inconnu",
  period_invalid: "Dates invalides",
  period_order: "La fin doit être après le début",
  grace_invalid: "Délai de reprise invalide (0 à 1 440 minutes)",
  suspension_in_past: "La reprise prévue est déjà passée",
  cannot_delete_self: "Vous ne pouvez pas supprimer votre propre compte",
  cannot_delete_last_admin: "Impossible de supprimer le dernier administrateur",
  cannot_demote_last_admin: "Impossible de rétrograder le dernier administrateur",
  backup_not_found: "Sauvegarde introuvable",
  trigger_url_not_allowed: "Cette URL de déclenchement n’est pas autorisée",
  invalid_guest_target: "Cible de VM/LXC invalide",
  missing_target_ref: "Référence de la cible manquante",
  missing_trigger_url: "URL de déclenchement manquante",
  docker_unavailable: "Docker n’est pas disponible",
  proxmox_unavailable: "Proxmox n’est pas configuré",
  truenas_unavailable: "TrueNAS n’est pas configuré",
  adguard_unavailable: "AdGuard n’est pas configuré",
  home_assistant_unavailable: "Home Assistant n’est pas configuré",
  too_many_requests: "Trop de tentatives, réessayez plus tard",
  account_exists: "Un compte porte déjà ce nom",
  household_exists: "Vous avez déjà un foyer portant ce nom",
  household_not_empty: "Ce foyer n’est pas vide : retirez les membres, désactivez les modules et supprimez les données d’abord",
  cannot_remove_last_owner: "Un foyer doit conserver au moins un responsable",
  owner_required: "Réservé aux responsables du foyer",
  same_user: "Choisissez une autre personne",
  account_has_transactions: "Ce compte contient des opérations : clôturez-le plutôt que de le supprimer",
  account_linked: "Ce compte est utilisé par un objectif, un crédit, un échéancier ou un relevé : retirez ce lien d’abord",
  confirmation_required: "Confirmation incomplète : nom du compte et montant revu requis",
  account_changed: "Le compte a changé depuis la revue : rouvrez la revue avant de supprimer",
  confirmation_mismatch: "Le nom saisi ne correspond pas",
  invalid_transfer_required: "Ce compte a un solde : choisissez le compte qui le reçoit",
  // Docker agent / engine refusals relayed by the backend
  agent_target_protected: "Cette cible est protégée par l’agent Docker : elle ne peut être ni arrêtée ni redémarrée",
  agent_identity_unknown: "L’agent Docker ne sait pas encore lequel de ces conteneurs il est : par précaution, aucun arrêt ni redémarrage",
  agent_target_not_allowed: "Ce conteneur est hors du périmètre autorisé pour l’agent Docker",
  agent_action_not_allowed: "Cette action n’est pas autorisée par l’agent Docker",
  agent_not_found: "Conteneur introuvable : actualisez la liste",
  agent_timeout: "L’agent Docker met trop de temps à répondre",
  agent_unauthorized: "L’agent Docker refuse la demande (clé ou horloge incorrecte)",
  agent_stale_request: "L’heure du serveur et celle de l’agent Docker sont trop différentes",
  agent_invalid_target: "Référence de conteneur invalide",
  not_supported: "Cette fonction n’est pas prise en charge par la version de l’agent Docker installée",
  logs_unavailable: "Journaux indisponibles pour le moment",
  unauthorized: "Accès refusé",
  stale_request: "Demande trop ancienne, réessayez",
};
/** A raw machine code (snake_case, agent_http_502, ECONNREFUSED…) must never reach a person: say what happened in French and keep the code as a discreet detail. */
export function humanMessage(code: string): string {
  if (ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  const http = code.match(/^agent_http_(\d{3})$/); if (http) return `L’agent Docker a répondu avec une erreur (${http[1]})`;
  if (/^[a-z0-9_.:-]+$/i.test(code) && !code.includes(" ")) return `Opération impossible pour le moment (détail technique : ${code})`;
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|network|timeout/i.test(code)) return "Service injoignable pour le moment";
  return code;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && csrfToken) {
    headers.set("x-csrf-token", csrfToken);
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    method,
    headers,
    credentials: "include",
  });

  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      message = body.error ? humanMessage(String(body.error)) : message;
    } catch {
      // ignore parse failure
    }
    // A revoked/expired session mid-use: let the auth store drop the user and cache.
    if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event("auth:expired"));
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined, headers }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string, body?: unknown) => request<T>(path, { method: "DELETE", body: body ? JSON.stringify(body) : undefined }),
};
