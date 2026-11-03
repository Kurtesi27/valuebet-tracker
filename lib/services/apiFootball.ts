import axios from "axios";
import type { CompetitionType } from "@/lib/math/eloTypes";

const API_BASE_URL = "https://v3.football.api-sports.io";
const FINISHED_STATUSES = new Set(["FT", "AET", "PEN"]);
const LISBON_TIME_ZONE = "Europe/Lisbon";

export type ApiFootballFinishedFixture = {
	fixtureId: number;
	leagueId: number;
	leagueName: string;
	leagueCountry: string;
	competitionKey: string;
	competitionType: CompetitionType;
	playedAt: string;
	homeTeamId: number;
	homeTeamName: string;
	awayTeamId: number;
	awayTeamName: string;
	homeGoals: number;
	awayGoals: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function getCompetition(
	leagueId: number,
	leagueName: string,
	leagueCountry: string,
	leagueType: string,
): { competitionKey: string; competitionType: CompetitionType } {
	const normalizedName = leagueName.toLocaleLowerCase("en");
	if (
		/\buefa\b|europa league|conference league/.test(normalizedName) ||
		(/champions league/.test(normalizedName) &&
			leagueCountry.toLocaleLowerCase("en") === "world")
	) {
		const uefaCompetitionKeys: Record<string, string> = {
			"2": "soccer_uefa_champs_league",
			"3": "soccer_uefa_europa_league",
			"848": "soccer_uefa_europa_conference_league",
		};
		return {
			competitionKey:
				uefaCompetitionKeys[String(leagueId)] ?? `api-football:${leagueId}`,
			competitionType: "EUROPE",
		};
	}
	if (/friendly/.test(`${normalizedName} ${leagueType.toLocaleLowerCase("en")}`)) {
		return {
			competitionKey: `api-football:${leagueId}`,
			competitionType: "FRIENDLY",
		};
	}
	if (
		leagueCountry.toLocaleLowerCase("en") === "england" &&
		/league cup/.test(normalizedName)
	) {
		return {
			competitionKey: "football_england_efl_cup",
			competitionType: "LEAGUE_CUP",
		};
	}
	if (/league cup/.test(normalizedName)) {
		return {
			competitionKey: `api-football:${leagueId}`,
			competitionType: "LEAGUE_CUP",
		};
	}
	if (/cup|copa|coupe|pokal|taça|taca/.test(normalizedName)) {
		return {
			competitionKey: `api-football:${leagueId}`,
			competitionType: "DOMESTIC_CUP",
		};
	}

	const domesticLeagues: Record<string, string> = {
		"39": "soccer_epl",
		"40": "soccer_efl_champ",
		"61": "soccer_france_ligue_one",
		"78": "soccer_germany_bundesliga",
		"88": "soccer_netherlands_eredivisie",
		"94": "soccer_portugal_primeira_liga",
		"103": "soccer_norway_eliteserien",
		"113": "soccer_sweden_allsvenskan",
		"135": "soccer_italy_serie_a",
		"140": "soccer_spain_la_liga",
		"144": "soccer_belgium_first_div",
		"203": "soccer_turkey_super_league",
	};
	const competitionKey =
		domesticLeagues[String(leagueId)] ?? `api-football:${leagueId}`;

	return { competitionKey, competitionType: "LEAGUE" };
}

export function parseFinishedFixtures(
	value: unknown,
): ApiFootballFinishedFixture[] {
	if (!isRecord(value) || !Array.isArray(value.response)) {
		throw new Error("A resposta da API-Football veio num formato inválido.");
	}

	if (isRecord(value.errors) && Object.keys(value.errors).length > 0) {
		throw new Error(
			`A API-Football devolveu erros: ${Object.values(value.errors).join(", ")}`,
		);
	}
	if (Array.isArray(value.errors) && value.errors.length > 0) {
		throw new Error(
			`A API-Football devolveu erros: ${value.errors.join(", ")}`,
		);
	}
	if (typeof value.errors === "string" && value.errors.trim()) {
		throw new Error(`A API-Football devolveu erros: ${value.errors}`);
	}

	return value.response.flatMap((item) => {
		if (!isRecord(item)) return [];
		const fixture = item.fixture;
		const league = item.league;
		const teams = item.teams;
		const goals = item.goals;
		if (
			!isRecord(fixture) ||
			!isRecord(fixture.status) ||
			!FINISHED_STATUSES.has(
				typeof fixture.status.short === "string" ? fixture.status.short : "",
			) ||
			!isRecord(league) ||
			!isRecord(teams) ||
			!isRecord(teams.home) ||
			!isRecord(teams.away) ||
			!isRecord(goals) ||
			!isPositiveInteger(fixture.id) ||
			!isPositiveInteger(league.id) ||
			!isPositiveInteger(teams.home.id) ||
			!isPositiveInteger(teams.away.id) ||
			typeof fixture.date !== "string" ||
			!Number.isFinite(new Date(fixture.date).getTime()) ||
			typeof league.name !== "string" ||
			typeof league.country !== "string" ||
			typeof teams.home.name !== "string" ||
			typeof teams.away.name !== "string" ||
			!isNonNegativeInteger(goals.home) ||
			!isNonNegativeInteger(goals.away)
		) {
			return [];
		}

		const competition = getCompetition(
			league.id,
			league.name,
			league.country,
			typeof league.type === "string" ? league.type : "",
		);
		return [
			{
				fixtureId: fixture.id,
				leagueId: league.id,
				leagueName: league.name.trim(),
				leagueCountry: league.country.trim(),
				...competition,
				playedAt: new Date(fixture.date).toISOString(),
				homeTeamId: teams.home.id,
				homeTeamName: teams.home.name.trim(),
				awayTeamId: teams.away.id,
				awayTeamName: teams.away.name.trim(),
				homeGoals: goals.home,
				awayGoals: goals.away,
			},
		];
	});
}

function dateInLisbon(date: Date): string {
	const parts = new Intl.DateTimeFormat("en-CA", {
		timeZone: LISBON_TIME_ZONE,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).formatToParts(date);
	const part = (type: Intl.DateTimeFormatPartTypes) =>
		parts.find((entry) => entry.type === type)?.value ?? "";
	return `${part("year")}-${part("month")}-${part("day")}`;
}

function shiftDate(date: string, days: number): string {
	const shifted = new Date(`${date}T12:00:00.000Z`);
	shifted.setUTCDate(shifted.getUTCDate() + days);
	return shifted.toISOString().slice(0, 10);
}

export function getFixtureDates(now: Date = new Date()): string[] {
	const today = dateInLisbon(now);
	return [shiftDate(today, -1), today];
}

function describeRequestError(error: unknown): string {
	if (!axios.isAxiosError(error)) {
		return error instanceof Error ? error.message : "Erro desconhecido.";
	}
	const status = error.response?.status;
	if (status === 401 || status === 403) {
		return "A chave API_FOOTBALL_KEY é inválida ou não tem autorização (401/403).";
	}
	if (status === 429) return "A quota diária da API-Football foi esgotada.";
	if (error.code === "ECONNABORTED") {
		return "A API-Football demorou demasiado tempo a responder.";
	}
	return `Falha de rede ao consultar a API-Football${status ? ` (${status})` : ""}.`;
}

export async function fetchFinishedFixtures(
	now: Date = new Date(),
): Promise<ApiFootballFinishedFixture[]> {
	const apiKey = process.env.API_FOOTBALL_KEY;
	if (!apiKey) {
		throw new Error(
			"A variável de ambiente API_FOOTBALL_KEY não está configurada no servidor.",
		);
	}

	const dates = getFixtureDates(now);
	const fixtures = new Map<number, ApiFootballFinishedFixture>();

	try {
		for (const date of dates) {
			const response = await axios.get<unknown>(`${API_BASE_URL}/fixtures`, {
				headers: { "x-apisports-key": apiKey },
				params: {
					date,
					timezone: LISBON_TIME_ZONE,
				},
				timeout: 20_000,
			});
			const parsed = parseFinishedFixtures(response.data);
			parsed.forEach((fixture) => fixtures.set(fixture.fixtureId, fixture));
		}
	} catch (error) {
		throw new Error(describeRequestError(error), { cause: error });
	}

	return [...fixtures.values()].sort(
		(first, second) =>
			first.playedAt.localeCompare(second.playedAt) ||
			first.fixtureId - second.fixtureId,
	);
}
