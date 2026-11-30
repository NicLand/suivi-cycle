// Applique la couleur choisie avant le premier affichage (évite un flash de la couleur par défaut).
// Script classique, chargé de façon synchrone dans <head>.
(function () {
  try {
    var data = JSON.parse(localStorage.getItem('suivi-cycle:data') || 'null');
    var theme = data && data.settings && data.settings.theme;
    if (theme && theme !== 'framboise') document.documentElement.setAttribute('data-theme', theme);
  } catch (e) { /* stockage indisponible : thème par défaut */ }
}());
