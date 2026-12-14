// Section « Brief » de l'assistant : le brief du matin préparé par Claude (table raw.briefs).
// S'appuie sur les outils de app.js et taches.js (sb, etat, rendre, echapper, dateLongue…), chargés avant ce fichier.

Object.assign(etat, {
  briefs: [],        // les 30 derniers briefs, du plus récent au plus ancien
  indexBrief: 0,     // brief affiché (0 = le plus récent)
});

async function chargerBriefs() {
  const { data, error } = await sb.from("briefs").select("date_brief, contenu, cree_le")
    .order("date_brief", { ascending: false }).limit(30);
  if (error) throw error;
  etat.briefs = data;
  etat.indexBrief = 0;
}

// Le brief est un texte : une phrase d'accroche, puis des blocs qui commencent par 📅, 📬 ou ⚠️.
const BLOCS_BRIEF = [
  { emoji: "📅", cle: "agenda", titre: "Agenda" },
  { emoji: "📬", cle: "traiter", titre: "À traiter" },
  { emoji: "⚠️", cle: "rater", titre: "À ne pas rater" },
];

function decouperBrief(texte) {
  const lignes = String(texte)
    .replace(/<\/?routine_summary>/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const resultat = { accroche: "", blocs: [], fin: [] };
  let bloc = null;
  for (const ligne of lignes) {
    // Un en-tête de bloc = l'emoji suivi de son titre (« ⚠️ en même temps que » reste une ligne d'agenda)
    const debut = ligne.slice(0, 40).toLowerCase();
    const type = BLOCS_BRIEF.find((b) => ligne.startsWith(b.emoji.replace("️", "")) && debut.includes(b.titre.toLowerCase()));
    if (type) {
      // « 📅 Agenda : 09h45 – Daily » : ce qui suit les deux-points est déjà un élément
      const deuxPoints = ligne.indexOf(":");
      const reste = deuxPoints >= 0 ? ligne.slice(deuxPoints + 1).trim() : "";
      bloc = { ...type, lignes: reste ? [reste] : [] };
      resultat.blocs.push(bloc);
    } else if (!resultat.accroche && !bloc) {
      resultat.accroche = ligne;
    } else if (bloc) {
      bloc.lignes.push(ligne.replace(/^[-•·]\s*/, ""));
    } else {
      resultat.fin.push(ligne);
    }
  }
  return resultat;
}

const ICONES_BRIEF = {
  agenda: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>',
  traiter: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v12H8l-4 4z"/></svg>',
  rater: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  calme: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>',
};

function heureBrief(iso) {
  const d = new Date(iso);
  return `${d.getHours()} h ${String(d.getMinutes()).padStart(2, "0")}`;
}

function ecranBrief() {
  const b = etat.briefs[etat.indexBrief];
  const titre = b ? dateLongue(b.date_brief).replace(/^./, (c) => c.toUpperCase()) : "Brief du matin";
  const entete = `
    ${navigationSections()}
    <header class="entete">
      <div>
        <h1>${titre}</h1>
        ${b ? `<p class="dates sans-marge">Brief de ${heureBrief(b.cree_le)}${b.date_brief !== aujourdhui() ? " · pas de brief plus récent" : ""}</p>` : ""}
      </div>
      <div class="actions">
        <button class="icone" data-action="brief" data-decalage="1" aria-label="Brief précédent" ${etat.indexBrief >= etat.briefs.length - 1 ? "disabled" : ""}>${ICONES.precedent}</button>
        <button class="icone" data-action="brief" data-decalage="-1" aria-label="Brief suivant" ${etat.indexBrief <= 0 ? "disabled" : ""}>${ICONES.suivant}</button>
        <button class="icone" data-action="deconnexion" aria-label="Se déconnecter">${ICONES.sortir}</button>
      </div>
    </header>
    ${etat.erreur ? `<p class="erreur">${echapper(etat.erreur)}</p>` : ""}`;

  if (!b) {
    return `${entete}<p class="vide">Pas encore de brief.<br>Il arrive en semaine vers 7 h 55.</p>${messageBrief()}`;
  }

  const { accroche, blocs, fin } = decouperBrief(b.contenu);
  const calme = !blocs.length && /rien d.urgent/i.test(accroche);
  const corps = calme
    ? `<div class="brief-calme">${ICONES_BRIEF.calme}<p>${echapper(accroche)}</p></div>`
    : `${accroche ? `<p class="brief-accroche">${echapper(accroche)}</p>` : ""}
      ${blocs.map((bloc) => `
        <section class="carte brief-bloc ${bloc.cle}">
          <h2>${ICONES_BRIEF[bloc.cle]}${bloc.titre}</h2>
          ${bloc.lignes.map((l) => ligneBrief(bloc, l)).join("")}
          ${bloc.cle === "rater" && bloc.lignes.some((l) => tachePourLigne(l)) ? '<p class="note brief-aide">Glisse une tâche : vers la droite = faite, vers la gauche = supprimée.</p>' : ""}
        </section>`).join("")}`;

  return `
    ${entete}
    ${corps}
    ${fin.length ? `<p class="note brief-fin">${fin.map(echapper).join("<br>")}</p>` : ""}
    <button class="bouton secondaire" data-action="section" data-section="taches">Voir mes tâches</button>
    <p class="note brief-signature">Préparé par Claude · lecture seule</p>
    ${messageBrief()}`;
}

const messageBrief = () => messageAvecAnnulation();

// Retrouve la tâche d'une ligne « À ne pas rater » (« titre · Espace · depuis le JJ/MM »).
// Le brief raccourcit les titres à 60 caractères : on compare le début. Les engagements (🤝) ne sont pas des tâches.
const normaliser = (texte) => texte.toLowerCase().replace(/[…]|\.{3}$/g, "").replace(/\s+/g, " ").trim();
function tachePourLigne(ligne) {
  if (ligne.startsWith("🤝") || ligne.startsWith("+")) return null;
  const titre = normaliser(ligne.split(" · ")[0]);
  if (titre.length < 6) return null;
  const correspond = (t) => {
    const x = normaliser(t.titre);
    return x === titre || x.startsWith(titre) || titre.startsWith(x);
  };
  return etat.taches.find((t) => estOuverte(t) && correspond(t)) ?? etat.taches.find(correspond) ?? null;
}

function ligneBrief(bloc, ligne) {
  const t = bloc.cle === "rater" ? tachePourLigne(ligne) : null;
  if (!t) return `<p class="brief-ligne">${echapper(ligne)}</p>`;
  return `<div class="brief-ligne tache ${estOuverte(t) ? "" : "finie"}" data-id="${t.id}"><span class="titre-tache">${echapper(ligne)}</span></div>`;
}

// Renvoie true si l'action concernait le brief
function actionBrief(cible) {
  if (cible.dataset.action !== "brief") return false;
  const i = etat.indexBrief + Number(cible.dataset.decalage);
  if (i >= 0 && i < etat.briefs.length) { etat.indexBrief = i; window.scrollTo(0, 0); rendre(); }
  return true;
}
