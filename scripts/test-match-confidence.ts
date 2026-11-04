import assert from "node:assert/strict";
import {
	calculateMarketProbabilities,
	estimateMatchConfidence,
	getCompetitionWeight,
	type HistoricalMatch,
} from "@/lib/math/matchConfidence";
import { normalizeTeamName } from "@/lib/math/teamIdentity";

assert.equal(normalizeTeamName("Shakhtar Donetsk"), "shakhtar");
assert.equal(normalizeTeamName("Sporting CP"), "sporting");
assert.equal(normalizeTeamName("Gençlerbirliği S.K."), normalizeTeamName("Genclerbirligi"));
assert.equal(normalizeTeamName("Deportivo La Coruna"), normalizeTeamName("Depor"));
assert.equal(normalizeTeamName("Halmstad"), normalizeTeamName("Halmstads BK"));
assert.equal(normalizeTeamName("Bolton"), normalizeTeamName("Bolton Wanderers"));
assert.equal(normalizeTeamName("Union Saint-Gilloise"), normalizeTeamName("St Gillis"));
assert.equal(normalizeTeamName("FC Copenhagen"), normalizeTeamName("FC Kobenhavn"));
assert.equal(normalizeTeamName("Red Star Belgrade"), normalizeTeamName("Crvena Zvezda"));
assert.equal(normalizeTeamName("AS Roma"), normalizeTeamName("Roma"));
assert.equal(
	normalizeTeamName("US Sassuolo Calcio"),
	normalizeTeamName("Sassuolo"),
);
assert.equal(normalizeTeamName("Hammarby IF"), normalizeTeamName("Hammarby"));
assert.equal(
	normalizeTeamName("IF Elfsborg"),
	normalizeTeamName("Elfsborg"),
);
assert.equal(normalizeTeamName("KAA Gent"), normalizeTeamName("Gent"));
assert.equal(
	normalizeTeamName("KV Kortrijk"),
	normalizeTeamName("Kortrijk"),
);
assert.equal(normalizeTeamName("Angers SCO"), normalizeTeamName("Angers"));
assert.equal(normalizeTeamName("KV Mechelen"), normalizeTeamName("Mechelen"));
assert.equal(
	normalizeTeamName("Cercle Brugge KSV"),
	normalizeTeamName("Cercle Brugge"),
);
assert.equal(normalizeTeamName("Tromso"), normalizeTeamName("Tromsø"));
assert.equal(normalizeTeamName("IFK Goteborg"), normalizeTeamName("Göteborg"));
assert.equal(normalizeTeamName("AC Milan"), normalizeTeamName("Milan"));
assert.equal(
	normalizeTeamName("TSG Hoffenheim"),
	normalizeTeamName("Hoffenheim"),
);
assert.equal(
	normalizeTeamName("Brighton and Hove Albion"),
	normalizeTeamName("Brighton"),
);
assert.equal(normalizeTeamName("Standard Liege"), normalizeTeamName("Standard"));
assert.equal(
	normalizeTeamName("Royal Antwerp"),
	normalizeTeamName("Antwerp"),
);
assert.equal(
	normalizeTeamName("Académico de Viseu"),
	normalizeTeamName("Ac Viseu"),
);
assert.equal(
	normalizeTeamName("Vitória SC"),
	normalizeTeamName("Guimaraes"),
);
assert.equal(normalizeTeamName("CF Estrela"), normalizeTeamName("Estrela Amadora"));
assert.equal(
	normalizeTeamName("Gazişehir Gaziantep"),
	normalizeTeamName("Gaziantep"),
);
assert.equal(
	normalizeTeamName("Torku Konyaspor"),
	normalizeTeamName("Konyaspor"),
);
assert.equal(
	normalizeTeamName("Çaykur Rizespor"),
	normalizeTeamName("Rizespor"),
);
assert.equal(
	normalizeTeamName("Fortuna Sittard"),
	normalizeTeamName("Sittard"),
);
assert.equal(
	normalizeTeamName("FC Twente Enschede"),
	normalizeTeamName("Twente"),
);
assert.equal(
	normalizeTeamName("Borussia Mönchengladbach"),
	normalizeTeamName("Gladbach"),
);
assert.equal(
	normalizeTeamName("Eintracht Frankfurt"),
	normalizeTeamName("Frankfurt"),
);
assert.equal(
	normalizeTeamName("Hamburger SV"),
	normalizeTeamName("Hamburg"),
);
assert.equal(normalizeTeamName("Bayern Munich"), normalizeTeamName("Bayern München"));
assert.equal(normalizeTeamName("Atlético Madrid"), normalizeTeamName("Atletico"));
assert.equal(
	normalizeTeamName("Lech Poznań"),
	normalizeTeamName("Lech"),
);
assert.equal(
	normalizeTeamName("Universitatea Craiova"),
	normalizeTeamName("Craiova"),
);
assert.equal(
	normalizeTeamName("KF Egnatia"),
	normalizeTeamName("Egnatia Rrogozhi"),
);
assert.equal(normalizeTeamName("AEK Athens"), normalizeTeamName("AEK"));
assert.equal(normalizeTeamName("Marselha"), normalizeTeamName("Marseille"));
assert.equal(
	normalizeTeamName("Bayern de Munique"),
	normalizeTeamName("Bayern München"),
);
assert.equal(normalizeTeamName("Nápoles"), normalizeTeamName("Napoli"));
assert.equal(
	normalizeTeamName("Inter de Milão"),
	normalizeTeamName("Internazionale"),
);
assert.equal(normalizeTeamName("Auxerre"), normalizeTeamName("AJ Auxerre"));
assert.equal(normalizeTeamName("Brest"), normalizeTeamName("Stade Brestois 29"));
assert.equal(normalizeTeamName("Lille"), normalizeTeamName("Lille OSC"));
assert.equal(normalizeTeamName("Lyon"), normalizeTeamName("Olympique Lyonnais"));
assert.equal(
	normalizeTeamName("Marseille"),
	normalizeTeamName("Olympique de Marseille"),
);
assert.equal(normalizeTeamName("Nice"), normalizeTeamName("OGC Nice"));
assert.equal(
	normalizeTeamName("RC Lens"),
	normalizeTeamName("Racing Club de Lens"),
);
assert.equal(
	normalizeTeamName("Rennes"),
	normalizeTeamName("Stade Rennais FC 1901"),
);
assert.equal(
	normalizeTeamName("Strasbourg"),
	normalizeTeamName("RC Strasbourg Alsace"),
);
assert.equal(normalizeTeamName("Troyes"), normalizeTeamName("ES Troyes AC"));
assert.equal(
	normalizeTeamName("Rayo Vallecano"),
	normalizeTeamName("Rayo Vallecano de Madrid"),
);
assert.equal(
	normalizeTeamName("Real Sociedad"),
	normalizeTeamName("Real Sociedad de Fútbol"),
);
assert.equal(
	normalizeTeamName("Atlético Madrid"),
	normalizeTeamName("Club Atlético de Madrid"),
);
assert.equal(
	normalizeTeamName("FSV Mainz 05"),
	normalizeTeamName("1. FSV Mainz 05"),
);
assert.equal(
	normalizeTeamName("Elversberg"),
	normalizeTeamName("SV 07 Elversberg"),
);
assert.equal(
	normalizeTeamName("SC Paderborn"),
	normalizeTeamName("SC Paderborn 07"),
);
assert.equal(
	normalizeTeamName("Union Berlin"),
	normalizeTeamName("1. FC Union Berlin"),
);
assert.equal(
	normalizeTeamName("TSG Hoffenheim"),
	normalizeTeamName("TSG 1899 Hoffenheim"),
);
assert.equal(
	normalizeTeamName("Parma"),
	normalizeTeamName("Parma Calcio 1913"),
);
assert.equal(
	normalizeTeamName("Bologna"),
	normalizeTeamName("Bologna FC 1909"),
);
assert.equal(normalizeTeamName("Lazio"), normalizeTeamName("SS Lazio"));
assert.equal(normalizeTeamName("Genoa"), normalizeTeamName("Genoa CFC"));
assert.equal(
	normalizeTeamName("Inter Milan"),
	normalizeTeamName("FC Internazionale Milano"),
);
assert.equal(normalizeTeamName("Como"), normalizeTeamName("Como 1907"));
assert.equal(
	normalizeTeamName("Fiorentina"),
	normalizeTeamName("ACF Fiorentina"),
);
assert.equal(
	normalizeTeamName("Sporting Lisbon"),
	normalizeTeamName("Sporting Clube de Portugal"),
);
assert.equal(normalizeTeamName("Estoril"), normalizeTeamName("GD Estoril Praia"));
assert.equal(
	normalizeTeamName("CF Estrela"),
	normalizeTeamName("CF Estrela da Amadora"),
);
assert.equal(
	normalizeTeamName("Benfica"),
	normalizeTeamName("Sport Lisboa e Benfica"),
);
assert.equal(normalizeTeamName("Braga"), normalizeTeamName("Sporting Clube de Braga"));
assert.equal(
	normalizeTeamName("Willem II"),
	normalizeTeamName("Willem II Tilburg"),
);
assert.equal(normalizeTeamName("FC Zwolle"), normalizeTeamName("PEC Zwolle"));
assert.equal(normalizeTeamName("SC Telstar"), normalizeTeamName("Telstar 1963"));
assert.equal(normalizeTeamName("Excelsior"), normalizeTeamName("SBV Excelsior"));
assert.equal(
	normalizeTeamName("Feyenoord"),
	normalizeTeamName("Feyenoord Rotterdam"),
);
assert.equal(
	normalizeTeamName("FC Twente Enschede"),
	normalizeTeamName("FC Twente '65"),
);
assert.equal(normalizeTeamName("AZ Alkmaar"), normalizeTeamName("AZ"));
assert.equal(
	normalizeTeamName("Deportivo La Coruña"),
	normalizeTeamName("Depor"),
);
assert.equal(normalizeTeamName("AIK Stockholm"), normalizeTeamName("AIK"));
assert.equal(normalizeTeamName("Stoke City"), normalizeTeamName("Stoke"));
assert.equal(
	normalizeTeamName("Sheffield Utd"),
	normalizeTeamName("Sheffield United"),
);
assert.equal(normalizeTeamName("Lincoln"), normalizeTeamName("Lincoln City"));
assert.equal(normalizeTeamName("LASK Linz"), normalizeTeamName("LASK"));
assert.equal(
	normalizeTeamName("Slovan Bratislava"),
	normalizeTeamName("Slovan"),
);
assert.equal(
	normalizeTeamName("SC Cambuur"),
	normalizeTeamName("SC Cambuur-Leeuwarden"),
);
assert.equal(normalizeTeamName("NEC Nijmegen"), normalizeTeamName("NEC"));
assert.equal(normalizeTeamName("Kasimpasa SK"), normalizeTeamName("Kasımpaşa"));
assert.equal(
	normalizeTeamName("Basaksehir"),
	normalizeTeamName("İstanbul Başakşehir"),
);
assert.equal(normalizeTeamName("Erzurum BB"), normalizeTeamName("Erzurumspor"));
assert.equal(
	normalizeTeamName("Manchester United"),
	normalizeTeamName("Man United"),
);
assert.notEqual(
	normalizeTeamName("Manchester United"),
	normalizeTeamName("Manchester City"),
);

const aliasedTeamMatch = estimateMatchConfidence({
	homeTeam: "AS Roma",
	awayTeam: "US Sassuolo Calcio",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_italy_serie_a",
	odds: { home: 2, draw: 3.5, away: 4 },
	history: [{
		id: "roma-recent",
		startsAt: "2026-11-01T18:00:00Z",
		homeTeam: "Roma",
		awayTeam: "Sassuolo",
		homeGoals: 2,
		awayGoals: 0,
		competitionKey: "soccer_italy_serie_a",
		source: "API-Football",
		awayEloBefore: 1600,
	}],
	teamRatings: new Map([
		["roma", 1866],
		["sassuolo", 1671],
	]),
});
assert.ok(aliasedTeamMatch);
assert.equal(aliasedTeamMatch.homeElo, 1866);
assert.equal(aliasedTeamMatch.awayElo, 1671);
assert.deepEqual(aliasedTeamMatch.homeForm, ["V"]);
assert.equal(aliasedTeamMatch.homeOpponentEloAverage, 1600);

const translatedTeamMatch = estimateMatchConfidence({
	homeTeam: "Marseille",
	awayTeam: "Paris FC",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_france_ligue_one",
	odds: { home: 2, draw: 3.5, away: 4 },
	history: [{
		id: "marselha-recent",
		startsAt: "2026-11-01T18:00:00Z",
		homeTeam: "Marselha",
		awayTeam: "Angers",
		homeGoals: 1,
		awayGoals: 0,
		competitionKey: "soccer_france_ligue_one",
		source: "API-Football",
	}],
	teamRatings: new Map([
		["marseille", 1764],
		["paris", 1710],
		["angers", 1599],
	]),
});
assert.ok(translatedTeamMatch);
assert.equal(translatedTeamMatch.homeElo, 1764);
assert.deepEqual(translatedTeamMatch.homeForm, ["V"]);

const market = calculateMarketProbabilities({
	home: 1.8,
	draw: 3.6,
	away: 4.5,
});
assert.ok(market);
assert.ok(
	Math.abs(market.home + market.draw + market.away - 1) < 1e-10,
);

assert.equal(
	getCompetitionWeight("soccer_uefa_champs_league", "soccer_uefa_champs_league"),
	1.2,
);
assert.equal(
	getCompetitionWeight("soccer_uefa_champs_league", "soccer_epl"),
	1,
);
assert.equal(
	getCompetitionWeight(
		"soccer_uefa_champs_league",
		"football_england_efl_cup",
	),
	0.8,
);
assert.equal(
	getCompetitionWeight(
		"soccer_epl",
		"api-football:123",
		"DOMESTIC_CUP",
	),
	0.8,
);
assert.equal(getCompetitionWeight("soccer_epl", "soccer_epl"), 1.2);
assert.equal(
	getCompetitionWeight("soccer_epl", "soccer_uefa_champs_league"),
	1,
);
assert.equal(
	getCompetitionWeight("soccer_epl", "football_england_efl_cup"),
	0.8,
);

const odds = { home: 2, draw: 3.5, away: 4 };
const marketOnly = estimateMatchConfidence({
	homeTeam: "Home FC",
	awayTeam: "Away FC",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_epl",
	odds,
	history: [],
});
assert.ok(marketOnly);
assert.equal(marketOnly.source, "market");
assert.equal(marketOnly.homeTeamMatches, 0);

const history: HistoricalMatch[] = [];
for (let index = 0; index < 12; index += 1) {
	const day = String(index + 1).padStart(2, "0");
	const competitionKey: HistoricalMatch["competitionKey"] =
		index % 3 === 0
			? "soccer_uefa_champs_league"
			: index % 3 === 1
				? "soccer_epl"
				: "football_england_efl_cup";
	history.push(
		{
			id: `home-${index}`,
			startsAt: `2026-10-${day}T18:00:00Z`,
			homeTeam: "Home FC",
			awayTeam: `Opponent ${index}`,
			homeGoals: 2,
			awayGoals: 0,
			competitionKey,
			source: "football-data.org",
		},
		{
			id: `away-${index}`,
			startsAt: `2026-10-${day}T20:00:00Z`,
			homeTeam: `Opponent ${index}`,
			awayTeam: "Away FC",
			homeGoals: 1,
			awayGoals: 0,
			competitionKey,
			source: "football-data.org",
		},
	);
}
history.push({
	id: "same-day",
	startsAt: "2026-11-20T09:00:00Z",
	homeTeam: "Home FC",
	awayTeam: "Away FC",
	homeGoals: 0,
	awayGoals: 10,
	competitionKey: "soccer_epl",
	source: "football-data.org",
});

const hybrid = estimateMatchConfidence({
	homeTeam: "Home FC",
	awayTeam: "Away FC",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_epl",
	odds,
	history,
	teamRatings: new Map(
		Array.from({ length: 12 }, (_, index): [string, number] => [
			`opponent${index}`,
			1700 + index,
		]),
	),
});
assert.ok(hybrid);
assert.equal(hybrid.source, "hybrid");
assert.equal(hybrid.homeTeamMatches, 10);
assert.equal(hybrid.awayTeamMatches, 10);
assert.equal(hybrid.historyMatches, 20);
assert.deepEqual(hybrid.homeForm, ["V", "V", "V", "V", "V"]);
assert.deepEqual(hybrid.awayForm, ["D", "D", "D", "D", "D"]);
assert.equal(hybrid.homeOpponentEloCount, 5);
assert.equal(hybrid.awayOpponentEloCount, 5);
assert.equal(hybrid.homeOpponentEloAverage, 1709);
assert.equal(hybrid.awayOpponentEloAverage, 1709);
assert.ok(hybrid.probabilities.home > marketOnly.probabilities.home);
assert.ok(hybrid.historySources.includes("football-data.org"));
assert.ok(
	Math.abs(
		hybrid.probabilities.home +
			hybrid.probabilities.draw +
			hybrid.probabilities.away -
			1,
	) < 1e-10,
);

const onlyNineEach = history.filter(
	(match) =>
		match.id !== "home-0" &&
		match.id !== "away-0" &&
		match.id !== "home-1" &&
		match.id !== "away-1" &&
		match.id !== "home-2" &&
		match.id !== "away-2",
);
const incomplete = estimateMatchConfidence({
	homeTeam: "Home FC",
	awayTeam: "Away FC",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_epl",
	odds,
	history: onlyNineEach,
});
assert.ok(incomplete);
assert.equal(incomplete.source, "market");
assert.equal(incomplete.homeTeamMatches, 9);
assert.equal(incomplete.awayTeamMatches, 9);
assert.equal(incomplete.homeForm.length, 5);
assert.equal(incomplete.homeOpponentEloCount, 0);
assert.equal(incomplete.homeOpponentEloAverage, null);

const insufficientOpponents = estimateMatchConfidence({
	homeTeam: "Home FC",
	awayTeam: "Away FC",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_epl",
	odds,
	history,
	teamRatings: new Map([["opponent11", 1800]]),
});
assert.ok(insufficientOpponents);
assert.deepEqual(insufficientOpponents.homeForm, ["V", "V", "V", "V", "V"]);
assert.equal(insufficientOpponents.homeOpponentEloCount, 1);
assert.equal(insufficientOpponents.homeOpponentEloAverage, 1800);

const lastHomeMatch = history.find((match) => match.id === "home-11");
assert.ok(lastHomeMatch);
const historicalOpponentElo = estimateMatchConfidence({
	homeTeam: "Home FC",
	awayTeam: "Away FC",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_epl",
	odds,
	history: [{ ...lastHomeMatch, awayEloBefore: 1550 }],
	teamRatings: new Map([
		["home", 1800],
		["away", 1500],
		["opponent11", 1800],
	]),
});
assert.ok(historicalOpponentElo);
assert.equal(historicalOpponentElo.homeOpponentEloAverage, 1550);

const eloOnly = estimateMatchConfidence({
	homeTeam: "Home FC",
	awayTeam: "Away FC",
	startsAt: "2026-11-20T18:00:00Z",
	competitionKey: "soccer_epl",
	odds,
	history: [],
	teamRatings: new Map([
		["home", 1800],
		["away", 1500],
	]),
});
assert.ok(eloOnly);
assert.equal(eloOnly.source, "elo");
assert.equal(eloOnly.homeElo, 1800);
assert.equal(eloOnly.awayElo, 1500);
assert.ok(eloOnly.probabilities.home > marketOnly.probabilities.home);

console.info("Match confidence tests passed.");
