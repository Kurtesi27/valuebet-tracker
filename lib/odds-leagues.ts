export const ODDS_LEAGUES = [
	{ key: "soccer_epl", name: "Premier League (Inglaterra)" },
	{ key: "soccer_spain_la_liga", name: "La Liga (Espanha)" },
	{ key: "soccer_germany_bundesliga", name: "Bundesliga (Alemanha)" },
	{ key: "soccer_italy_serie_a", name: "Serie A (Itália)" },
	{ key: "soccer_france_ligue_one", name: "Ligue 1 (França)" },
	{ key: "soccer_portugal_primeira_liga", name: "Primeira Liga (Portugal)" },
	{ key: "soccer_netherlands_eredivisie", name: "Eredivisie (Países Baixos)" },
	{ key: "soccer_belgium_first_div", name: "First Division A (Bélgica)" },
	{ key: "soccer_efl_champ", name: "Championship (Inglaterra)" },
	{ key: "soccer_sweden_allsvenskan", name: "Allsvenskan (Suécia)" },
	{ key: "soccer_norway_eliteserien", name: "Eliteserien (Noruega)" },
	{ key: "soccer_turkey_super_league", name: "Süper Lig (Turquia)" },
	{ key: "soccer_uefa_champs_league", name: "Liga dos Campeões (UEFA)" },
	{ key: "soccer_uefa_europa_league", name: "Liga Europa (UEFA)" },
	{ key: "soccer_uefa_europa_conference_league", name: "Liga Conferência (UEFA)" },
] as const;

export type OddsLeagueKey = (typeof ODDS_LEAGUES)[number]["key"];

export function isOddsLeagueKey(value: unknown): value is OddsLeagueKey {
	return ODDS_LEAGUES.some((league) => league.key === value);
}

export function getOddsLeagueName(key: string): string {
	return ODDS_LEAGUES.find((league) => league.key === key)?.name ?? key;
}
