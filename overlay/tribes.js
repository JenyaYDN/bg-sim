// Minion types: names (uk / en) and identity colours, shared by the overlay strip and the statistics tab.
.pragma library

var T = {
    BEAST:      { uk: "Звірі",      en: "Beasts",      c: "#c98a3c" },
    DEMON:      { uk: "Демони",     en: "Demons",      c: "#9887ef" },
    DRAGON:     { uk: "Дракони",    en: "Dragons",     c: "#e24d8b" },
    ELEMENTAL:  { uk: "Елементалі", en: "Elementals",  c: "#e76624" },
    MECH:       { uk: "Механізми",  en: "Mechs",       c: "#9aa3ae" },
    MURLOC:     { uk: "Мурлоки",    en: "Murlocs",     c: "#338ced" },
    NAGA:       { uk: "Наги",       en: "Naga",        c: "#2bb3c0" },
    PIRATE:     { uk: "Пірати",     en: "Pirates",     c: "#d28e05" },
    QUILBOAR:   { uk: "Свинобрази", en: "Quilboar",    c: "#eb6263" },
    UNDEAD:     { uk: "Нежить",     en: "Undead",      c: "#00a888" },
    ABERRATION: { uk: "Аберації",   en: "Aberrations", c: "#b06ad8" },
    MIXED:      { uk: "Мікс",       en: "Mixed",       c: "#5b636e" }
};

function name(lang, t) { var x = T[t]; return x ? (lang === "en" ? x.en : x.uk) : t }
function color(t) { var x = T[t]; return x ? x.c : "#5b636e" }
