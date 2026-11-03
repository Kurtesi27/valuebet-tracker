import type { OddsLeagueKey } from "@/lib/odds-leagues";
import type { CompetitionType } from "@/lib/math/eloTypes";
import { normalizeTeamName } from "@/lib/math/teamIdentity";

export type MatchOutcome = "home" | "draw" | "away";

export type MatchProbabilities = {
	home: number;
	draw: number;
	away: number;
};

export type MatchOdds = MatchProbabilities;
export type HistoryCompetitionKey =
	| OddsLeagueKey
	| "football_england_efl_cup"
	| `api-football:${number}`;
export type MatchHistorySource =
	| "football-data.org"
	| "TheSportsDB"
	| "API-Football";

export type HistoricalMatch = {
	id: string;
	startsAt: string;
	homeTeam: string;
	awayTeam: string;
	homeGoals: number;
	awayGoals: number;
	competitionKey: HistoryCompetitionKey;
	source: MatchHistorySource;
	competitionType?: CompetitionType;
	homeEloBefore?: number;
	awayEloBefore?: number;
};

export type MatchConfidence = {
	probabilities: MatchProbabilities;
	source: "market" | "elo" | "hybrid";
	historyMatches: number;
	homeTeamMatches: number;
	awayTeamMatches: number;
	historySources: MatchHistorySource[];
	homeElo: number | null;
	awayElo: number | null;
	homeForm: ("V" | "E" | "D")[];
	awayForm: ("V" | "E" | "D")[];
	homeOpponentEloAverage: number | null;
	awayOpponentEloAverage: number | null;
	homeOpponentEloCount: number;
	awayOpponentEloCount: number;
};

type CompetitionKind = "domestic-league" | "continental" | "domestic-cup";

const INITIAL_RATING = 1500;
const HOME_ADVANTAGE = 45;
const ELO_K_FACTOR = 20;
const DRAW_PRIOR_WEIGHT = 8;
const MAX_HISTORY_WEIGHT = 0.35;
const LAST_TEAM_MATCHES = 10;
const OPPONENT_CONTEXT_MATCHES = 5;

const COMPETITION_KINDS: Partial<Record<HistoryCompetitionKey, CompetitionKind>> = {
	soccer_epl: "domestic-league",
	soccer_spain_la_liga: "domestic-league",
	soccer_germany_bundesliga: "domestic-league",
	soccer_italy_serie_a: "domestic-league",
	soccer_france_ligue_one: "domestic-league",
	soccer_portugal_primeira_liga: "domestic-league",
	soccer_netherlands_eredivisie: "domestic-league",
	soccer_belgium_first_div: "domestic-league",
	soccer_efl_champ: "domestic-league",
	soccer_sweden_allsvenskan: "domestic-league",
	soccer_norway_eliteserien: "domestic-league",
	soccer_turkey_super_league: "domestic-league",
	soccer_uefa_champs_league: "continental",
	soccer_uefa_europa_league: "continental",
	soccer_uefa_europa_conference_league: "continental",
	football_england_efl_cup: "domestic-cup",
};

function isValidProbabilities(value: MatchProbabilities): boolean {
	return (
		[value.home, value.draw, value.away].every(
			(probability) => Number.isFinite(probability) && probability > 0,
		) &&
		Math.abs(value.home + value.draw + value.away - 1) < 1e-8
	);
}

export function calculateMarketProbabilities(
	odds: MatchOdds,
): MatchProbabilities | null {
	if (
		![odds.home, odds.draw, odds.away].every(
			(odd) => Number.isFinite(odd) && odd > 1,
		)
	) {
		return null;
	}

	const raw = {
		home: 1 / odds.home,
		draw: 1 / odds.draw,
		away: 1 / odds.away,
	};
	const total = raw.home + raw.draw + raw.away;
	if (!Number.isFinite(total) || total <= 0) return null;

	return {
		home: raw.home / total,
		draw: raw.draw / total,
		away: raw.away / total,
	};
}

export function getCompetitionWeight(
	target: HistoryCompetitionKey,
	history: HistoryCompetitionKey,
	historyType?: CompetitionType,
): number {
	if (target === history) return 1.2;

	if (historyType === "DOMESTIC_CUP" || historyType === "LEAGUE_CUP") {
		return 0.8;
	}
	const historyKind = COMPETITION_KINDS[history];
	if (historyKind === "domestic-cup") return 0.8;
	return 1;
}

function eloExpectedScore(ratingDifference: number): number {
	return 1 / (1 + 10 ** (-ratingDifference / 400));
}

function clamp(value: number, minimum: number, maximum: number): number {
	return Math.min(maximum, Math.max(minimum, value));
}

function isValidHistoryMatch(
	match: HistoricalMatch,
	targetDate: string,
): boolean {
	return (
		match.startsAt.slice(0, 10) < targetDate &&
		Number.isFinite(new Date(match.startsAt).getTime()) &&
		normalizeTeamName(match.homeTeam) !== "" &&
		normalizeTeamName(match.awayTeam) !== "" &&
		normalizeTeamName(match.homeTeam) !== normalizeTeamName(match.awayTeam) &&
		Number.isInteger(match.homeGoals) &&
		Number.isInteger(match.awayGoals) &&
		match.homeGoals >= 0 &&
		match.awayGoals >= 0
	);
}

function getLastTeamMatches(
	history: readonly HistoricalMatch[],
	team: string,
): HistoricalMatch[] {
	return history
		.filter(
			(match) =>
				normalizeTeamName(match.homeTeam) === team ||
				normalizeTeamName(match.awayTeam) === team,
		)
		.sort((first, second) => second.startsAt.localeCompare(first.startsAt))
		.slice(0, LAST_TEAM_MATCHES);
}

function getTeamRecentSummary(
	matches: readonly HistoricalMatch[],
	team: string,
	teamRatings: ReadonlyMap<string, number>,
): {
	form: ("V" | "E" | "D")[];
	opponentEloAverage: number | null;
	opponentEloCount: number;
} {
	const recentMatches = matches.slice(0, 5);
	const form: ("V" | "E" | "D")[] = [];
	const opponentElos: number[] = [];

	for (const match of recentMatches) {
		const isHome = normalizeTeamName(match.homeTeam) === team;
		const teamGoals = isHome ? match.homeGoals : match.awayGoals;
		const opponentGoals = isHome ? match.awayGoals : match.homeGoals;
		form.push(
			teamGoals === opponentGoals ? "E" : teamGoals > opponentGoals ? "V" : "D",
		);

		const opponent = normalizeTeamName(isHome ? match.awayTeam : match.homeTeam);
		const recordedOpponentElo = isHome
			? match.awayEloBefore
			: match.homeEloBefore;
		const opponentElo =
			recordedOpponentElo !== undefined && Number.isFinite(recordedOpponentElo)
				? recordedOpponentElo
				: teamRatings.get(opponent);
		if (opponentElo !== undefined && Number.isFinite(opponentElo)) {
			opponentElos.push(opponentElo);
		}
	}

	return {
		form,
		opponentEloAverage:
			opponentElos.length > 0
				? opponentElos.reduce((sum, elo) => sum + elo, 0) / opponentElos.length
				: null,
		opponentEloCount: opponentElos.length,
	};
}

export function estimateMatchConfidence(input: {
	homeTeam: string;
	awayTeam: string;
	startsAt: string;
	competitionKey: HistoryCompetitionKey;
	odds: MatchOdds;
	history: readonly HistoricalMatch[];
	teamRatings?: ReadonlyMap<string, number>;
}): MatchConfidence | null {
	const market = calculateMarketProbabilities(input.odds);
	const targetDate = input.startsAt.slice(0, 10);
	if (
		!market ||
		!targetDate ||
		!Number.isFinite(new Date(input.startsAt).getTime())
	) {
		return null;
	}

	const homeName = normalizeTeamName(input.homeTeam);
	const awayName = normalizeTeamName(input.awayTeam);
	if (!homeName || !awayName || homeName === awayName) return null;

	const allHistory = input.history
		.filter((match) => isValidHistoryMatch(match, targetDate))
		.sort((first, second) => first.startsAt.localeCompare(second.startsAt));

	const homeLastTen = getLastTeamMatches(allHistory, homeName);
	const awayLastTen = getLastTeamMatches(allHistory, awayName);
	const homeElo = input.teamRatings?.get(homeName) ?? null;
	const awayElo = input.teamRatings?.get(awayName) ?? null;
	const teamRatings = input.teamRatings ?? new Map<string, number>();
	const homeRecentSummary = getTeamRecentSummary(
		homeLastTen,
		homeName,
		teamRatings,
	);
	const awayRecentSummary = getTeamRecentSummary(
		awayLastTen,
		awayName,
		teamRatings,
	);
	const recentSummary = {
		homeForm: homeRecentSummary.form,
		awayForm: awayRecentSummary.form,
		homeOpponentEloAverage: homeRecentSummary.opponentEloAverage,
		awayOpponentEloAverage: awayRecentSummary.opponentEloAverage,
		homeOpponentEloCount: homeRecentSummary.opponentEloCount,
		awayOpponentEloCount: awayRecentSummary.opponentEloCount,
	};
	const hasCurrentElo =
		homeElo !== null &&
		awayElo !== null &&
		Number.isFinite(homeElo) &&
		Number.isFinite(awayElo);
	const selectedMatches = new Map<string, HistoricalMatch>();
	for (const match of [...homeLastTen, ...awayLastTen]) {
		selectedMatches.set(match.id, match);
	}
	const formHistory = [...selectedMatches.values()].sort((first, second) =>
		first.startsAt.localeCompare(second.startsAt),
	);

	const hasFormHistory =
		homeLastTen.length >= LAST_TEAM_MATCHES &&
		awayLastTen.length >= LAST_TEAM_MATCHES;
	if (
		!hasFormHistory &&
		!hasCurrentElo
	) {
		return {
			probabilities: market,
			source: "market",
			historyMatches: formHistory.length,
			homeTeamMatches: homeLastTen.length,
			awayTeamMatches: awayLastTen.length,
			historySources: [
				...new Set(formHistory.map((match) => match.source)),
			],
			homeElo,
			awayElo,
			...recentSummary,
		};
	}

	if (
		homeLastTen.length < LAST_TEAM_MATCHES ||
		awayLastTen.length < LAST_TEAM_MATCHES
	) {
		selectedMatches.clear();
	}

	const targetTeams = new Set([homeName, awayName]);
	const opponentTeams = new Set(
		formHistory.flatMap((match) => [
			normalizeTeamName(match.homeTeam),
			normalizeTeamName(match.awayTeam),
		]),
	);
	for (const targetTeam of targetTeams) opponentTeams.delete(targetTeam);
	if (hasFormHistory) {
		for (const opponent of opponentTeams) {
			for (const match of getLastTeamMatches(allHistory, opponent).slice(
				0,
				OPPONENT_CONTEXT_MATCHES,
			)) {
				selectedMatches.set(match.id, match);
			}
		}
	}
	const ratingHistory = [...selectedMatches.values()].sort((first, second) =>
		first.startsAt.localeCompare(second.startsAt),
	);

	const ratings = new Map<string, number>();
	const priorOutcomes: { ratingDifference: number; wasDraw: boolean }[] = [];

	function ratingFor(team: string): number {
		return ratings.get(team) ?? INITIAL_RATING;
	}

	for (const match of hasFormHistory ? formHistory : []) {
		const matchHome = normalizeTeamName(match.homeTeam);
		const matchAway = normalizeTeamName(match.awayTeam);
		const ratingDifference =
			ratingFor(matchHome) + HOME_ADVANTAGE - ratingFor(matchAway);
		const expectedHomeScore = eloExpectedScore(ratingDifference);
		const actualHomeScore =
			match.homeGoals === match.awayGoals
				? 0.5
				: match.homeGoals > match.awayGoals
					? 1
					: 0;
		const ratingChange =
			ELO_K_FACTOR *
			getCompetitionWeight(
				input.competitionKey,
				match.competitionKey,
				match.competitionType,
			) *
			(actualHomeScore - expectedHomeScore);

		ratings.set(matchHome, ratingFor(matchHome) + ratingChange);
		ratings.set(matchAway, ratingFor(matchAway) - ratingChange);
		priorOutcomes.push({
			ratingDifference,
			wasDraw: match.homeGoals === match.awayGoals,
		});
	}

	const formRatingDifference =
		ratingFor(homeName) + HOME_ADVANTAGE - ratingFor(awayName);
	const ratingDifference = hasCurrentElo
		? homeElo + HOME_ADVANTAGE - awayElo
		: formRatingDifference;
	const leagueDrawRate =
		priorOutcomes.length > 0
			? priorOutcomes.filter((match) => match.wasDraw).length /
				priorOutcomes.length
			: 0.28;
	const similarMatches = priorOutcomes.filter(
		(match) => Math.abs(match.ratingDifference - formRatingDifference) <= 150,
	);
	const drawSample =
		similarMatches.length > 0 ? similarMatches : priorOutcomes;
	const observedDraws = drawSample.filter((match) => match.wasDraw).length;
	const drawProbability = clamp(
		drawSample.length > 0
			? (observedDraws + leagueDrawRate * DRAW_PRIOR_WEIGHT) /
				(drawSample.length + DRAW_PRIOR_WEIGHT)
			: 0.28,
		0.18,
		0.38,
	);
	const modelFromDifference = (difference: number): MatchProbabilities => {
		const expectedHomeScore = eloExpectedScore(difference);
		return {
			home: (1 - drawProbability) * expectedHomeScore,
			draw: drawProbability,
			away: (1 - drawProbability) * (1 - expectedHomeScore),
		};
	};
	const formModel = modelFromDifference(formRatingDifference);
	const eloModel = modelFromDifference(ratingDifference);
	const model = hasCurrentElo && hasFormHistory
		? {
				home: (eloModel.home + formModel.home) / 2,
				draw: (eloModel.draw + formModel.draw) / 2,
				away: (eloModel.away + formModel.away) / 2,
			}
		: hasCurrentElo
			? eloModel
			: formModel;
	const historyWeight = MAX_HISTORY_WEIGHT;
	const probabilities = {
		home: market.home * (1 - historyWeight) + model.home * historyWeight,
		draw: market.draw * (1 - historyWeight) + model.draw * historyWeight,
		away: market.away * (1 - historyWeight) + model.away * historyWeight,
	};

	if (!isValidProbabilities(probabilities)) return null;

	return {
		probabilities,
		source: hasFormHistory ? "hybrid" : hasCurrentElo ? "elo" : "market",
		historyMatches: ratingHistory.length,
		homeTeamMatches: homeLastTen.length,
		awayTeamMatches: awayLastTen.length,
		historySources: [...new Set(ratingHistory.map((match) => match.source))],
		homeElo,
		awayElo,
		...recentSummary,
	};
}
