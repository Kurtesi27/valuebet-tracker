import axios from "axios";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
	getOddsLeagueName,
	isOddsLeagueKey,
	ODDS_LEAGUES,
	type OddsLeagueKey,
} from "@/lib/odds-leagues";

const CACHE_TTL_MS = 30 * 60 * 1000;

export type CachedBookmakerOdds = {
	key: string;
	name: string;
	home: number;
	draw: number;
	away: number;
};

export type CachedOddsFixture = {
	id: string;
	leagueKey: OddsLeagueKey;
	league: string;
	startsAt: string;
	homeTeam: string;
	awayTeam: string;
	bookmakers: CachedBookmakerOdds[];
};

export type OddsCacheSnapshot = {
	fixtures: CachedOddsFixture[];
	leagues: {
		key: OddsLeagueKey;
		name: string;
		fetchedAt: string | null;
		eventCount: number;
	}[];
};

type RefreshResult = {
	snapshot: OddsCacheSnapshot;
	errors: string[];
	refreshedCount: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getValidOdds(
	value: unknown,
	homeTeam: string,
	awayTeam: string,
): { home: number; draw: number; away: number } | null {
	if (!isRecord(value) || !Array.isArray(value.markets)) return null;
	const market = value.markets.find(
		(candidate) => isRecord(candidate) && candidate.key === "h2h",
	);
	if (!isRecord(market) || !Array.isArray(market.outcomes)) return null;

	const normalized = market.outcomes.flatMap((outcome) => {
		if (
			!isRecord(outcome) ||
			typeof outcome.name !== "string" ||
			typeof outcome.price !== "number" ||
			!Number.isFinite(outcome.price) ||
			outcome.price <= 1
		) {
			return [];
		}
		return [
			{
				name: outcome.name.trim().toLocaleLowerCase("en"),
				price: outcome.price,
			},
		];
	});
	const home = normalized.find((outcome) => outcome.name === homeTeam.toLocaleLowerCase("en"));
	const away = normalized.find((outcome) => outcome.name === awayTeam.toLocaleLowerCase("en"));
	const draw = normalized.find((outcome) => outcome.name === "draw");
	if (!home || !draw || !away) return null;
	return { home: home.price, draw: draw.price, away: away.price };
}

function parseEvents(leagueKey: OddsLeagueKey, value: unknown): CachedOddsFixture[] {
	if (!Array.isArray(value)) {
		throw new Error("A The Odds API devolveu uma resposta inválida.");
	}

	return value.flatMap((event, index) => {
		if (
			!isRecord(event) ||
			typeof event.home_team !== "string" ||
			typeof event.away_team !== "string" ||
			typeof event.commence_time !== "string" ||
			!Number.isFinite(new Date(event.commence_time).getTime())
		) {
			return [];
		}
		const homeTeam = event.home_team.trim();
		const awayTeam = event.away_team.trim();
		if (!homeTeam || !awayTeam) return [];

		const bookmakers = Array.isArray(event.bookmakers)
			? event.bookmakers.flatMap((bookmaker) => {
					if (!isRecord(bookmaker)) return [];
					const odds = getValidOdds(bookmaker, homeTeam, awayTeam);
					if (!odds) return [];
					const key =
						typeof bookmaker.key === "string" ? bookmaker.key.trim() : "";
					const name =
						typeof bookmaker.title === "string" && bookmaker.title.trim()
							? bookmaker.title.trim()
							: key;
					if (!name) return [];
					return [{ key: key || name, name, ...odds }];
				})
			: [];

		const apiId = typeof event.id === "string" ? event.id : "";
		return [
			{
				id:
					apiId ||
					`${leagueKey}:${event.commence_time}:${homeTeam}:${awayTeam}:${index}`,
				leagueKey,
				league: getOddsLeagueName(leagueKey),
				startsAt: event.commence_time,
				homeTeam,
				awayTeam,
				bookmakers,
			},
		];
	});
}

function describeApiError(error: unknown): string {
	if (!axios.isAxiosError(error)) {
		return error instanceof Error ? error.message : "Falha de rede desconhecida.";
	}
	const status = error.response?.status;
	const payload = error.response?.data;
	const apiMessage =
		isRecord(payload) && typeof payload.message === "string"
			? payload.message
			: null;
	const apiCode =
		isRecord(payload) && typeof payload.error_code === "string"
			? payload.error_code
			: "";
	if (
		status === 429 ||
		/quota|credit|usage/i.test(`${apiCode} ${apiMessage ?? ""}`)
	) {
		return "A quota/créditos da The Odds API foram esgotados.";
	}
	if (status === 401 || status === 403) {
		return "A chave ODDS_API_KEY é inválida ou não tem autorização (401/403).";
	}
	if (apiMessage) return `The Odds API: ${apiMessage}`;
	if (error.code === "ECONNABORTED") {
		return "A The Odds API demorou demasiado tempo a responder.";
	}
	return `Falha de rede ao consultar a The Odds API${status ? ` (${status})` : ""}.`;
}

async function loadSnapshot(): Promise<OddsCacheSnapshot> {
	const cachedRows = await prisma.oddsApiCache.findMany();
	const rowsByLeague = new Map(cachedRows.map((row) => [row.sportKey, row]));
	const fixtures: CachedOddsFixture[] = [];

	for (const league of ODDS_LEAGUES) {
		const row = rowsByLeague.get(league.key);
		if (!row) continue;
		fixtures.push(...parseEvents(league.key, row.events));
	}
	fixtures.sort((first, second) => first.startsAt.localeCompare(second.startsAt));

	return {
		fixtures,
		leagues: ODDS_LEAGUES.map((league) => {
			const row = rowsByLeague.get(league.key);
			return {
				...league,
				fetchedAt: row?.fetchedAt.toISOString() ?? null,
				eventCount: row ? parseEvents(league.key, row.events).length : 0,
			};
		}),
	};
}

export async function getCachedOdds(): Promise<OddsCacheSnapshot> {
	return loadSnapshot();
}

export async function refreshOddsCache(
	leagueKeys: readonly OddsLeagueKey[],
): Promise<RefreshResult> {
	const errors: string[] = [];
	let refreshedCount = 0;
	const apiKey = process.env.ODDS_API_KEY;

	await Promise.all(
		leagueKeys.map(async (leagueKey) => {
			try {
				const cached = await prisma.oddsApiCache.findUnique({
					where: { sportKey: leagueKey },
					select: { fetchedAt: true },
				});
				if (cached && Date.now() - cached.fetchedAt.getTime() < CACHE_TTL_MS) {
					return;
				}
				if (!apiKey) {
					const message =
						"A variável de ambiente ODDS_API_KEY não está configurada no servidor.";
					if (!errors.includes(message)) errors.push(message);
					return;
				}

				const response = await axios.get<unknown>(
					`https://api.the-odds-api.com/v4/sports/${encodeURIComponent(leagueKey)}/odds/`,
					{
						params: {
							apiKey,
							regions: "eu",
							markets: "h2h",
							oddsFormat: "decimal",
						},
						timeout: 15_000,
					},
				);
				if (!Array.isArray(response.data)) {
					throw new Error("A The Odds API devolveu uma resposta inválida.");
				}

				const events = response.data as Prisma.InputJsonValue;
				await prisma.oddsApiCache.upsert({
					where: { sportKey: leagueKey },
					create: { sportKey: leagueKey, events, fetchedAt: new Date() },
					update: { events, fetchedAt: new Date() },
				});
				refreshedCount += 1;
			} catch (error) {
				errors.push(`${getOddsLeagueName(leagueKey)}: ${describeApiError(error)}`);
			}
		}),
	);

	return { snapshot: await loadSnapshot(), errors, refreshedCount };
}

export async function findCachedFixture(
	leagueKey: OddsLeagueKey,
	fixtureId: string,
): Promise<CachedOddsFixture | null> {
	const row = await prisma.oddsApiCache.findUnique({
		where: { sportKey: leagueKey },
		select: { events: true },
	});
	if (!row) return null;
	return (
		parseEvents(leagueKey, row.events).find((fixture) => fixture.id === fixtureId) ??
		null
	);
}

export function isValidOddsLeague(value: unknown): value is OddsLeagueKey {
	return isOddsLeagueKey(value);
}
