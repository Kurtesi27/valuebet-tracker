import axios from "axios";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
	getOddsLeagueName,
	ODDS_LEAGUES,
	type OddsLeagueKey,
} from "@/lib/odds-leagues";
import type {
	HistoricalMatch,
	HistoryCompetitionKey,
	MatchHistorySource,
} from "@/lib/math/matchConfidence";
import type { ApiFootballFinishedFixture } from "@/lib/services/apiFootball";

const HISTORY_CACHE_TTL_MS = 30 * 60 * 1000;
const HISTORY_CACHE_PREFIX = "match-history:v2:";
const FOOTBALL_DATA_MIN_MATCHES = 30;

const FOOTBALL_DATA_CODES: Partial<Record<HistoryCompetitionKey, string>> = {
	soccer_epl: "PL",
	soccer_spain_la_liga: "PD",
	soccer_germany_bundesliga: "BL1",
	soccer_italy_serie_a: "SA",
	soccer_france_ligue_one: "FL1",
	soccer_portugal_primeira_liga: "PPL",
	soccer_netherlands_eredivisie: "DED",
	soccer_uefa_champs_league: "CL",
	football_england_efl_cup: "ELC",
};

const THESPORTSDB_LEAGUE_IDS: Partial<Record<HistoryCompetitionKey, string>> = {
	soccer_epl: "4328",
	soccer_spain_la_liga: "4335",
	soccer_germany_bundesliga: "4331",
	soccer_italy_serie_a: "4332",
	soccer_france_ligue_one: "4334",
	soccer_portugal_primeira_liga: "4344",
	soccer_netherlands_eredivisie: "4337",
	soccer_turkey_super_league: "4339",
	soccer_uefa_champs_league: "4480",
	soccer_uefa_europa_league: "4481",
};

const CONTINENTAL_COMPETITIONS: OddsLeagueKey[] = [
	"soccer_uefa_champs_league",
	"soccer_uefa_europa_league",
	"soccer_uefa_europa_conference_league",
];
const DOMESTIC_LEAGUES = ODDS_LEAGUES.map((league) => league.key).filter(
	(key) => !CONTINENTAL_COMPETITIONS.includes(key),
);
const API_FOOTBALL_ARCHIVE_LEAGUES = new Set<HistoryCompetitionKey>([
	"soccer_belgium_first_div",
	"soccer_efl_champ",
	"soccer_sweden_allsvenskan",
	"soccer_norway_eliteserien",
]);

export type CachedLeagueMatchHistory = {
	source: MatchHistorySource;
	matches: HistoricalMatch[];
	fetchedAt: string;
};

type RefreshHistoryResult = {
	errors: string[];
	refreshedCount: number;
};

type ProviderHistory = {
	source: MatchHistorySource;
	matches: HistoricalMatch[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseScore(value: unknown): number | null {
	if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
		return value;
	}
	if (typeof value === "string" && /^\d+$/.test(value)) {
		return Number(value);
	}
	return null;
}

function parseFootballDataMatches(
	value: unknown,
	competitionKey: HistoryCompetitionKey,
): HistoricalMatch[] {
	if (!isRecord(value) || !Array.isArray(value.matches)) {
		throw new Error("A resposta de football-data.org veio num formato inválido.");
	}

	return value.matches.flatMap((match, index) => {
		if (!isRecord(match) || match.status !== "FINISHED") return [];
		const score = isRecord(match.score) ? match.score.fullTime : null;
		const homeGoals = isRecord(score) ? parseScore(score.home) : null;
		const awayGoals = isRecord(score) ? parseScore(score.away) : null;
		const homeTeam = isRecord(match.homeTeam) ? match.homeTeam.name : null;
		const awayTeam = isRecord(match.awayTeam) ? match.awayTeam.name : null;
		if (
			typeof match.utcDate !== "string" ||
			!Number.isFinite(new Date(match.utcDate).getTime()) ||
			typeof homeTeam !== "string" ||
			typeof awayTeam !== "string" ||
			homeGoals === null ||
			awayGoals === null
		) {
			return [];
		}
		return [
			{
				id:
					typeof match.id === "number"
						? String(match.id)
						: `football-data:${match.utcDate}:${homeTeam}:${awayTeam}:${index}`,
				startsAt: match.utcDate,
				homeTeam: homeTeam.trim(),
				awayTeam: awayTeam.trim(),
				homeGoals,
				awayGoals,
				competitionKey,
				source: "football-data.org",
			},
		];
	});
}

function parseTheSportsDbMatches(
	value: unknown,
	competitionKey: HistoryCompetitionKey,
): HistoricalMatch[] {
	if (!isRecord(value)) {
		throw new Error("A resposta do TheSportsDB veio num formato inválido.");
	}
	if (value.events === null) return [];
	if (!Array.isArray(value.events)) {
		throw new Error("A resposta do TheSportsDB veio num formato inválido.");
	}

	return value.events.flatMap((event, index) => {
		if (!isRecord(event)) return [];
		const homeGoals = parseScore(event.intHomeScore);
		const awayGoals = parseScore(event.intAwayScore);
		if (
			typeof event.dateEvent !== "string" ||
			!Number.isFinite(new Date(`${event.dateEvent}T00:00:00Z`).getTime()) ||
			typeof event.strHomeTeam !== "string" ||
			typeof event.strAwayTeam !== "string" ||
			homeGoals === null ||
			awayGoals === null
		) {
			return [];
		}
		return [
			{
				id:
					typeof event.idEvent === "string"
						? event.idEvent
						: `thesportsdb:${event.dateEvent}:${event.strHomeTeam}:${event.strAwayTeam}:${index}`,
				startsAt: `${event.dateEvent}T00:00:00Z`,
				homeTeam: event.strHomeTeam.trim(),
				awayTeam: event.strAwayTeam.trim(),
				homeGoals,
				awayGoals,
				competitionKey,
				source: "TheSportsDB",
			},
		];
	});
}

function describeProviderError(
	provider: MatchHistorySource,
	error: unknown,
): string {
	if (!axios.isAxiosError(error)) {
		return error instanceof Error ? error.message : `Falha desconhecida em ${provider}.`;
	}
	const status = error.response?.status;
	if (status === 401 && provider === "football-data.org") {
		return "A chave FOOTBALL_DATA_API_KEY é inválida.";
	}
	if (status === 403 && provider === "football-data.org") {
		return "A competição não está incluída no acesso atual a football-data.org.";
	}
	if (status === 403) return "TheSportsDB recusou o pedido de resultados.";
	if (status === 404) return `${provider} não encontrou dados para esta competição.`;
	if (status === 429) {
		return "O limite de pedidos de um fornecedor de resultados foi atingido; tente novamente mais tarde.";
	}
	if (error.code === "ECONNABORTED") {
		return `${provider} demorou demasiado tempo a responder.`;
	}
	return `Falha de rede ao consultar ${provider}${status ? ` (${status})` : ""}.`;
}

function currentSeason(leagueKey: HistoryCompetitionKey): string {
	const now = new Date();
	const year = now.getUTCFullYear();
	if (
		leagueKey === "soccer_sweden_allsvenskan" ||
		leagueKey === "soccer_norway_eliteserien" ||
		leagueKey === "football_england_efl_cup"
	) {
		return String(year);
	}
	const seasonStartYear = now.getUTCMonth() >= 6 ? year : year - 1;
	return `${seasonStartYear}-${seasonStartYear + 1}`;
}

async function fetchFootballData(
	competitionKey: HistoryCompetitionKey,
	apiKey: string,
): Promise<ProviderHistory | null> {
	const competitionCode = FOOTBALL_DATA_CODES[competitionKey];
	if (!competitionCode) return null;

	const response = await axios.get<unknown>(
		`https://api.football-data.org/v4/competitions/${competitionCode}/matches`,
		{
			params: { status: "FINISHED" },
			headers: { "X-Auth-Token": apiKey },
			timeout: 15_000,
		},
	);
	const matches = parseFootballDataMatches(response.data, competitionKey);
	if (matches.length === 0) return null;
	return { source: "football-data.org", matches };
}

async function fetchTheSportsDb(
	competitionKey: HistoryCompetitionKey,
): Promise<ProviderHistory | null> {
	const leagueId = THESPORTSDB_LEAGUE_IDS[competitionKey];
	if (!leagueId) return null;

	const response = await axios.get<unknown>(
		"https://www.thesportsdb.com/api/v1/json/123/eventsseason.php",
		{
			params: { id: leagueId, s: currentSeason(competitionKey) },
			timeout: 15_000,
		},
	);
	const matches = parseTheSportsDbMatches(response.data, competitionKey);
	if (matches.length === 0) return null;
	return { source: "TheSportsDB", matches };
}

function historyCacheKey(competitionKey: HistoryCompetitionKey): string {
	return `${HISTORY_CACHE_PREFIX}${competitionKey}`;
}

function isHistoryCompetitionKey(
	value: string,
): value is HistoryCompetitionKey {
	return (
		value in FOOTBALL_DATA_CODES ||
		value in THESPORTSDB_LEAGUE_IDS ||
		API_FOOTBALL_ARCHIVE_LEAGUES.has(value as HistoryCompetitionKey)
	);
}

function parseCachedHistory(
	value: unknown,
	fetchedAt: Date,
	competitionKey: HistoryCompetitionKey,
): CachedLeagueMatchHistory | null {
	if (
		!isRecord(value) ||
		(value.source !== "football-data.org" &&
			value.source !== "TheSportsDB" &&
			value.source !== "API-Football") ||
		!Array.isArray(value.matches)
	) {
		return null;
	}
	const matches = value.matches.filter(
		(match): match is HistoricalMatch =>
			isRecord(match) &&
			typeof match.id === "string" &&
			typeof match.startsAt === "string" &&
			typeof match.homeTeam === "string" &&
			typeof match.awayTeam === "string" &&
			typeof match.homeGoals === "number" &&
			typeof match.awayGoals === "number" &&
			(match.source === "football-data.org" ||
				match.source === "TheSportsDB" ||
				match.source === "API-Football"),
	);
	return {
		source: value.source,
		matches: matches.map((match) => ({
			...match,
			competitionKey,
		})),
		fetchedAt: fetchedAt.toISOString(),
	};
}

export async function getCachedMatchHistory(
): Promise<Map<HistoryCompetitionKey, CachedLeagueMatchHistory>> {
	const rows = await prisma.oddsApiCache.findMany({
		where: {
			sportKey: { startsWith: HISTORY_CACHE_PREFIX },
		},
	});
	const result = new Map<HistoryCompetitionKey, CachedLeagueMatchHistory>();

	for (const row of rows) {
		const competitionKey = row.sportKey.slice(HISTORY_CACHE_PREFIX.length);
		if (!isHistoryCompetitionKey(competitionKey)) {
			continue;
		}
		if (
			API_FOOTBALL_ARCHIVE_LEAGUES.has(competitionKey) &&
			(!isRecord(row.events) || row.events.source !== "API-Football")
		) {
			continue;
		}
		const history = parseCachedHistory(
			row.events,
			row.fetchedAt,
			competitionKey,
		);
		if (history) result.set(competitionKey, history);
	}
	return result;
}

export async function archiveDailyApiFootballHistory(
	fixtures: readonly ApiFootballFinishedFixture[],
): Promise<number> {
	let archivedCount = 0;
	const now = new Date();

	for (const competitionKey of API_FOOTBALL_ARCHIVE_LEAGUES) {
		const incoming = fixtures
			.filter((fixture) => fixture.competitionKey === competitionKey)
			.map(
				(fixture): HistoricalMatch => ({
					id: `api-football:${fixture.fixtureId}`,
					startsAt: fixture.playedAt,
					homeTeam: fixture.homeTeamName,
					awayTeam: fixture.awayTeamName,
					homeGoals: fixture.homeGoals,
					awayGoals: fixture.awayGoals,
					competitionKey,
					source: "API-Football",
				}),
			);
		const cacheKey = historyCacheKey(competitionKey);
		const cached = await prisma.oddsApiCache.findUnique({
			where: { sportKey: cacheKey },
			select: { events: true },
		});
		const cachedValue = cached?.events;
		const existingMatches =
			isRecord(cachedValue) &&
			cachedValue.source === "API-Football" &&
			Array.isArray(cachedValue.matches)
				? cachedValue.matches.flatMap(
						(match): HistoricalMatch[] => {
							if (
								!isRecord(match) ||
								typeof match.id !== "string" ||
								typeof match.startsAt !== "string" ||
								typeof match.homeTeam !== "string" ||
								typeof match.awayTeam !== "string" ||
								typeof match.homeGoals !== "number" ||
								typeof match.awayGoals !== "number"
							) {
								return [];
							}
							return [{
								id: match.id,
								startsAt: match.startsAt,
								homeTeam: match.homeTeam,
								awayTeam: match.awayTeam,
								homeGoals: match.homeGoals,
								awayGoals: match.awayGoals,
								competitionKey,
								source: "API-Football",
							}];
						},
					)
				: [];
		const byId = new Map(existingMatches.map((match) => [match.id, match]));
		for (const match of incoming) {
			if (!byId.has(match.id)) archivedCount += 1;
			byId.set(match.id, match);
		}

		const events = {
			source: "API-Football",
			matches: [...byId.values()],
		} satisfies Prisma.InputJsonValue;
		await prisma.oddsApiCache.upsert({
			where: { sportKey: cacheKey },
			create: { sportKey: cacheKey, events, fetchedAt: now },
			update: { events, fetchedAt: now },
		});
	}

	return archivedCount;
}

async function refreshLeagueHistory(
	competitionKey: HistoryCompetitionKey,
	apiKey: string | undefined,
): Promise<{ history: ProviderHistory | null; errors: string[] }> {
	const errors: string[] = [];
	let footballDataHistory: ProviderHistory | null = null;
	if (apiKey && FOOTBALL_DATA_CODES[competitionKey]) {
		try {
			footballDataHistory = await fetchFootballData(competitionKey, apiKey);
		} catch (error) {
			errors.push(
				`${getOddsLeagueName(competitionKey)}: ${describeProviderError("football-data.org", error)}`,
			);
		}
	}

	if (
		footballDataHistory &&
		footballDataHistory.matches.length >= FOOTBALL_DATA_MIN_MATCHES
	) {
		return { history: footballDataHistory, errors };
	}

	let sportsDbHistory: ProviderHistory | null = null;
	if (THESPORTSDB_LEAGUE_IDS[competitionKey]) {
		try {
			sportsDbHistory = await fetchTheSportsDb(competitionKey);
		} catch (error) {
			errors.push(
				`${getOddsLeagueName(competitionKey)}: ${describeProviderError("TheSportsDB", error)}`,
			);
		}
	}

	if (
		footballDataHistory &&
		(!sportsDbHistory ||
			footballDataHistory.matches.length >= sportsDbHistory.matches.length)
	) {
		return { history: footballDataHistory, errors };
	}
	return { history: sportsDbHistory, errors };
}

export async function refreshMatchHistoryCache(
	leagueKeys: readonly OddsLeagueKey[],
): Promise<RefreshHistoryResult> {
	const errors: string[] = [];
	let refreshedCount = 0;
	const apiKey = process.env.FOOTBALL_DATA_API_KEY;
	const selectedContinental = leagueKeys.some((key) =>
		CONTINENTAL_COMPETITIONS.includes(key),
	);
	const historyKeys = new Set<HistoryCompetitionKey>([
		...leagueKeys,
		...CONTINENTAL_COMPETITIONS,
		...(selectedContinental ? DOMESTIC_LEAGUES : []),
		"football_england_efl_cup",
	]);
	const competitionsToRefresh = [...historyKeys].filter(
		(key) => FOOTBALL_DATA_CODES[key] || THESPORTSDB_LEAGUE_IDS[key],
	);
	let nextIndex = 0;

	async function worker() {
		while (nextIndex < competitionsToRefresh.length) {
			const index = nextIndex++;
			const competitionKey = competitionsToRefresh[index];
			const cacheKey = historyCacheKey(competitionKey);
			try {
				const cached = await prisma.oddsApiCache.findUnique({
					where: { sportKey: cacheKey },
					select: { fetchedAt: true },
				});
				if (cached && Date.now() - cached.fetchedAt.getTime() < HISTORY_CACHE_TTL_MS) {
					continue;
				}

				const { history, errors: providerErrors } = await refreshLeagueHistory(
					competitionKey,
					apiKey,
				);
				errors.push(...providerErrors);
				if (!history) continue;

				const events = {
					source: history.source,
					matches: history.matches,
				} satisfies Prisma.InputJsonValue;
				await prisma.oddsApiCache.upsert({
					where: { sportKey: cacheKey },
					create: { sportKey: cacheKey, events, fetchedAt: new Date() },
					update: { events, fetchedAt: new Date() },
				});
				refreshedCount += 1;
			} catch (error) {
				errors.push(
					`${getOddsLeagueName(competitionKey)}: ${error instanceof Error ? error.message : "Não foi possível guardar os resultados em cache."}`,
				);
			}
		}
	}

	await Promise.all(
		Array.from(
			{ length: Math.min(4, competitionsToRefresh.length) },
			() => worker(),
		),
	);
	return { errors, refreshedCount };
}
