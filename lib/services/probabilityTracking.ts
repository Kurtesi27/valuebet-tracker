import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
	PROBABILITY_BUCKETS,
	getTrackedOutcome,
	isTrackedOutcomeCorrect,
	isTrackedOutcome,
} from "@/lib/math/probabilityTracking";
import { normalizeTeamName } from "@/lib/math/teamIdentity";
import { ODDS_LEAGUES } from "@/lib/odds-leagues";
import type { CachedOddsFixture } from "@/lib/services/oddsApiCache";
import type { ApiFootballFinishedFixture } from "@/lib/services/apiFootball";

const LISBON_TIME_ZONE = "Europe/Lisbon";

function getLocalDate(date: Date): string {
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

export async function recordEligibleForecasts(
	fixtures: readonly CachedOddsFixture[],
	now: Date = new Date(),
): Promise<number> {
	const data = fixtures.flatMap((fixture) => {
		if (
			!fixture.confidence ||
			new Date(fixture.startsAt).getTime() <= now.getTime()
		) {
			return [];
		}
		const prediction = getTrackedOutcome(fixture.confidence.probabilities);
		if (!prediction) return [];
		return [
			{
				eventId: fixture.id,
				leagueKey: fixture.leagueKey,
				startsAt: new Date(fixture.startsAt),
				homeTeam: fixture.homeTeam,
				awayTeam: fixture.awayTeam,
				selection: prediction.selection,
				probability: prediction.probability,
				confidenceSource: fixture.confidence.source,
			},
		];
	});

	if (data.length === 0) return 0;
	const result = await prisma.probabilityForecast.createMany({
		data,
		skipDuplicates: true,
	});
	return result.count;
}

export async function settleFinishedForecasts(
	fixtures: readonly ApiFootballFinishedFixture[],
): Promise<number> {
	if (fixtures.length === 0) return 0;

	const timestamps = fixtures.map((fixture) => new Date(fixture.playedAt).getTime());
	const earliest = new Date(Math.min(...timestamps) - 36 * 60 * 60 * 1000);
	const latest = new Date(Math.max(...timestamps) + 36 * 60 * 60 * 1000);
	const pending = await prisma.probabilityForecast.findMany({
		where: {
			correct: null,
			startsAt: { gte: earliest, lte: latest },
		},
	});
	let settledCount = 0;

	for (const fixture of fixtures) {
		const fixtureDate = getLocalDate(new Date(fixture.playedAt));
		const homeName = normalizeTeamName(fixture.homeTeamName);
		const awayName = normalizeTeamName(fixture.awayTeamName);
		const matches = pending.filter(
			(forecast) =>
				forecast.leagueKey === fixture.competitionKey &&
				getLocalDate(forecast.startsAt) === fixtureDate &&
				normalizeTeamName(forecast.homeTeam) === homeName &&
				normalizeTeamName(forecast.awayTeam) === awayName,
		);
		if (matches.length !== 1) continue;

		const forecast = matches[0];
		if (!isTrackedOutcome(forecast.selection)) {
			throw new Error(
				`Previsão ${forecast.id} contém uma seleção inválida: ${forecast.selection}.`,
			);
		}
		const result = await prisma.probabilityForecast.updateMany({
			where: { id: forecast.id, correct: null },
			data: {
				correct: isTrackedOutcomeCorrect(forecast.selection, fixture.homeGoals, fixture.awayGoals),
				homeGoals: fixture.homeGoals,
				awayGoals: fixture.awayGoals,
				settledAt: new Date(),
			},
		});
		settledCount += result.count;
	}

	return settledCount;
}

export async function getProbabilityTrackingData(filters: {
	leagueKey?: string;
	team?: string;
} = {}) {
	const conditions: Prisma.Sql[] = [Prisma.sql`"probability" > 0.5`];
	if (filters.leagueKey) {
		conditions.push(Prisma.sql`"leagueKey" = ${filters.leagueKey}`);
	}
	if (filters.team) {
		conditions.push(
			Prisma.sql`CASE
				WHEN "selection" = 'home' THEN "homeTeam"
				WHEN "selection" = 'away' THEN "awayTeam"
				ELSE NULL
			END = ${filters.team}`,
		);
	}
	const whereClause = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;
	const teamConditions: Prisma.Sql[] = [
		Prisma.sql`"selection" IN ('home', 'away')`,
	];
	if (filters.leagueKey) {
		teamConditions.push(Prisma.sql`"leagueKey" = ${filters.leagueKey}`);
	}
	const teamWhereClause = Prisma.sql`WHERE ${Prisma.join(
		teamConditions,
		" AND ",
	)}`;
	const rows = await prisma.$queryRaw<
		{
			bucket: number;
			settledCount: number;
			correctCount: number;
			pendingCount: number;
		}[]
	>`
		SELECT
			CASE
				WHEN "probability" < 0.55 THEN 0
				WHEN "probability" < 0.60 THEN 1
				WHEN "probability" < 0.65 THEN 2
				WHEN "probability" < 0.70 THEN 3
				ELSE 4
			END AS bucket,
			COUNT(*) FILTER (WHERE "correct" IS NOT NULL)::int AS "settledCount",
			COUNT(*) FILTER (WHERE "correct" = TRUE)::int AS "correctCount",
			COUNT(*) FILTER (WHERE "correct" IS NULL)::int AS "pendingCount"
		FROM "ProbabilityForecast"
		${whereClause}
		GROUP BY bucket
	`;
	const statsByBucket = new Map(rows.map((row) => [row.bucket, row]));
	const [leagueRows, teamRows] = await Promise.all([
		prisma.probabilityForecast.findMany({
			distinct: ["leagueKey"],
			select: { leagueKey: true },
			orderBy: { leagueKey: "asc" },
		}),
		prisma.$queryRaw<{ team: string }[]>`
			SELECT DISTINCT CASE
				WHEN "selection" = 'home' THEN "homeTeam"
				WHEN "selection" = 'away' THEN "awayTeam"
				ELSE NULL
			END AS team
			FROM "ProbabilityForecast"
			${teamWhereClause}
			ORDER BY team
		`,
	]);

	return {
		buckets: PROBABILITY_BUCKETS.map((bucket, index) => {
			const stats = statsByBucket.get(index);
			const settledCount = stats?.settledCount ?? 0;
			const correctCount = stats?.correctCount ?? 0;
			return {
				label: bucket.label,
				settledCount,
				correctCount,
				pendingCount: stats?.pendingCount ?? 0,
				accuracy: settledCount > 0 ? correctCount / settledCount : null,
			};
		}),
		leagues: leagueRows
			.map(({ leagueKey }) =>
				ODDS_LEAGUES.find((league) => league.key === leagueKey),
			)
			.filter((league) => league !== undefined),
		teams: teamRows.map(({ team }) => team),
	};
}
